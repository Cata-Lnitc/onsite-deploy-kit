// The only long-running processes are the supervisor and its own job's descendants.
// The job handle is not inherited. A supervisor failure terminates only this instance.
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;

internal static class InstanceHost
{
    private static readonly string Root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".."));
    private static readonly string Home = Path.Combine(Root, ".onsite");
    private static readonly string LockPath = Path.Combine(Home, "session.lock");

    [StructLayout(LayoutKind.Sequential)]
    private struct Limits {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
        public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll")]
    private static extern bool SetInformationJobObject(IntPtr job, int type, ref Limits info, int size);
    [DllImport("kernel32.dll")]
    private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("iphlpapi.dll")]
    private static extern uint GetExtendedTcpTable(IntPtr data, ref int size, bool sort, int family, int table, uint reserved);

    private static bool OwnsLoopback(int pid, int port)
    {
        // AF_INET, TCP_TABLE_OWNER_PID_LISTENER. Do not open a socket to discover the owner.
        int size = 0;
        GetExtendedTcpTable(IntPtr.Zero, ref size, false, 2, 3, 0);
        if (size < 4) return false;
        IntPtr table = Marshal.AllocHGlobal(size);
        try {
            if (GetExtendedTcpTable(table, ref size, false, 2, 3, 0) != 0) return false;
            int count = Marshal.ReadInt32(table);
            const int rowSize = 24;
            for (int i = 0; i < count; i++) {
                int offset = 4 + i * rowSize;
                if (Marshal.ReadInt32(table, offset + 20) != pid) continue;
                int actualPort = (ushort)IPAddress.NetworkToHostOrder(Marshal.ReadInt16(table, offset + 8));
                if (actualPort == port && Marshal.ReadInt32(table, offset + 4) == 0x0100007f) return true;
            }
            return false;
        } finally { Marshal.FreeHGlobal(table); }
    }

    private static void PrepareHome()
    {
        var drive = new DriveInfo(Path.GetPathRoot(Home));
        if (drive.DriveType != DriveType.Fixed || drive.DriveFormat != "NTFS") throw new IOException();
        var user = WindowsIdentity.GetCurrent().User;
        if (Directory.Exists(Home)) {
            if ((File.GetAttributes(Home) & FileAttributes.ReparsePoint) != 0) throw new IOException();
            var current = Directory.GetAccessControl(Home);
            if (!current.AreAccessRulesProtected) throw new UnauthorizedAccessException();
            foreach (FileSystemAccessRule rule in current.GetAccessRules(true, true, typeof(SecurityIdentifier))) {
                if (rule.AccessControlType == AccessControlType.Allow && !user.Equals(rule.IdentityReference))
                    throw new UnauthorizedAccessException();
            }
            return;
        }
        var acl = new DirectorySecurity();
        acl.SetAccessRuleProtection(true, false);
        acl.AddAccessRule(new FileSystemAccessRule(user,
            FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit,
            PropagationFlags.None, AccessControlType.Allow));
        Directory.CreateDirectory(Home, acl);
    }

    private static int Run(string token, string plan, bool suite)
    {
        if (!Regex.IsMatch(token, "^[a-f0-9]{32}$") || !Regex.IsMatch(plan, "^[a-f0-9]{64}$")) return 4;
        PrepareHome();
        using (var lease = new FileStream(LockPath, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None)) {
            const int extendedLimitInformation = 9;
            const uint killOnClose = 0x2000;
            var limits = new Limits { Flags = killOnClose };
            // Keep the handle for the lifetime of this process, including while waiting on the worker.
            var job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero ||
                !SetInformationJobObject(job, extendedLimitInformation, ref limits, Marshal.SizeOf(limits)) ||
                !AssignProcessToJobObject(job, Process.GetCurrentProcess().Handle)) return 5;
            var info = new ProcessStartInfo {
                FileName = Path.Combine(Root, "runtime", "node.exe"),
                Arguments = (suite ? @"--no-addons src\suite\supervisor.ts " : @"--no-addons src\deploy\worker.ts ") + token + " " + plan,
                WorkingDirectory = Root, UseShellExecute = false, CreateNoWindow = true
            };
            using (var worker = Process.Start(info)) {
                worker.WaitForExit();
                return worker.ExitCode;
            }
        }
    }

    private static int Main(string[] args)
    {
        try {
            if (args.Length == 1 && args[0] == "locked") {
                if (!File.Exists(LockPath)) return 0;
                try { using (File.Open(LockPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) return 0; }
                catch (IOException ex) { return (ex.HResult & 0xffff) == 32 ? 2 : 3; }
            }
            if (args.Length == 1 && (args[0] == "seal" || args[0] == "unseal")) {
                var input = Convert.FromBase64String(Console.ReadLine());
                var context = Encoding.UTF8.GetBytes("OnsiteDeployKit/v1");
                var output = args[0] == "seal"
                    ? ProtectedData.Protect(input, context, DataProtectionScope.CurrentUser)
                    : ProtectedData.Unprotect(input, context, DataProtectionScope.CurrentUser);
                Console.Write(Convert.ToBase64String(output));
                return 0;
            }
            if (args.Length == 3 && args[0] == "owns")
                return OwnsLoopback(int.Parse(args[1]), int.Parse(args[2])) ? 0 : 2;
            if (args.Length == 3 && (args[0] == "run" || args[0] == "suite")) return Run(args[1], args[2], args[0] == "suite");
            return 4;
        } catch (Exception) { return 1; }
    }
}
