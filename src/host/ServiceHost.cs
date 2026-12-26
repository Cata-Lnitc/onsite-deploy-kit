// Explicitly registered by an operator on an approved host. No service registration occurs here.
using System;
using System.Diagnostics;
using System.IO;
using System.Security.AccessControl;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text.RegularExpressions;

internal sealed class ServiceHost : ServiceBase
{
    private static readonly string Root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".."));
    private readonly string profile;
    private Process process;

    private ServiceHost(string name, string selected)
    {
        ServiceName = name;
        profile = selected;
        CanStop = true;
        CanShutdown = true;
        AutoLog = false;
    }

    private static void NodeDirectory()
    {
        var home = Path.Combine(Root, ".onsite-node");
        var drive = new DriveInfo(Path.GetPathRoot(home));
        if (drive.DriveType != DriveType.Fixed || drive.DriveFormat != "NTFS") throw new IOException();
        var user = WindowsIdentity.GetCurrent().User;
        if (!Directory.Exists(home)) {
            var acl = new DirectorySecurity();
            acl.SetAccessRuleProtection(true, false);
            acl.AddAccessRule(new FileSystemAccessRule(user, FileSystemRights.FullControl,
                InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None,
                AccessControlType.Allow));
            Directory.CreateDirectory(home, acl);
        }
        if ((File.GetAttributes(home) & FileAttributes.ReparsePoint) != 0) throw new IOException();
        var current = Directory.GetAccessControl(home);
        if (!current.AreAccessRulesProtected) throw new UnauthorizedAccessException();
        foreach (FileSystemAccessRule rule in current.GetAccessRules(true, true, typeof(SecurityIdentifier))) {
            if (rule.AccessControlType == AccessControlType.Allow && !user.Equals(rule.IdentityReference))
                throw new UnauthorizedAccessException();
        }
    }

    private Process InvokeCli(string action)
    {
        var settings = new ProcessStartInfo {
            FileName = Path.Combine(Root, "runtime", "node.exe"),
            Arguments = @"--no-addons src\cli.ts " + (profile == "node" ? "node-app " : "") + action,
            WorkingDirectory = Root, UseShellExecute = false, CreateNoWindow = true
        };
        settings.EnvironmentVariables.Remove("NODE_OPTIONS");
        settings.EnvironmentVariables.Remove("NODE_PATH");
        settings.EnvironmentVariables.Remove("NODE_EXTRA_CA_CERTS");
        settings.EnvironmentVariables.Remove("NODE_V8_COVERAGE");
        settings.EnvironmentVariables["NODE_DISABLE_COMPILE_CACHE"] = "1";
        settings.EnvironmentVariables["ODK_SERVICE_START"] = "1";
        return Process.Start(settings);
    }

    protected override void OnStart(string[] args)
    {
        if (WindowsIdentity.GetCurrent().IsSystem) throw new InvalidOperationException("Use the provisioning identity");
        RequestAdditionalTime(360000);
        // Foreground Node process or a CLI that starts the privately leased Java job.
        process = InvokeCli("start");
        if (!process.WaitForExit(330000) || process.ExitCode != 0) throw new InvalidOperationException("Startup failed");
        process.Dispose();
        process = null;
    }

    private void StopInstance()
    {
        using (var child = InvokeCli("stop")) {
            if (!child.WaitForExit(345000) || child.ExitCode != 0) throw new InvalidOperationException("Shutdown failed");
        }
    }
    protected override void OnStop() { RequestAdditionalTime(360000); StopInstance(); }
    protected override void OnShutdown() { StopInstance(); }

    public static int Main(string[] args)
    {
        try {
            if (args.Length == 1 && args[0] == "private-node") {
                NodeDirectory();
                return 0;
            }
            if (args.Length != 2 || !Regex.IsMatch(args[0], "^ODK-[a-z0-9-]{1,64}$") ||
                (args[1] != "java" && args[1] != "node")) return 4;
            ServiceBase.Run(new ServiceHost(args[0], args[1]));
            return 0;
        } catch (Exception) { return 1; }
    }
}
