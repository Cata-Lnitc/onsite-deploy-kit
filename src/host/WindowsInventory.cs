// Local Windows inventory. Build with the .NET Framework compiler on the packaging host.
using Microsoft.Win32;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Management;
using System.Net.NetworkInformation;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static class WindowsInventory
{
    private static readonly List<string> missing = new List<string>();

    private static T Probe<T>(string name, Func<T> read, T unavailable = default(T))
    {
        try { return read(); }
        catch (Exception)
        {
            // Raw provider errors may disclose account names, machine names or paths.
            missing.Add(name);
            return unavailable;
        }
    }

    // All queries are constants in this assembly. Never accept a WMI target or query from the CLI.
    private static T[] Read<T>(string query, Func<ManagementBaseObject, T> project)
    {
        var options = new EnumerationOptions {
            Timeout = TimeSpan.FromSeconds(6), ReturnImmediately = true, Rewindable = false
        };
        using (var search = new ManagementObjectSearcher(new ManagementScope(@"\\.\root\cimv2"),
                                                         new ObjectQuery(query), options))
        using (var rows = search.Get())
        {
            var result = new List<T>();
            foreach (ManagementBaseObject row in rows)
            {
                using (row) { result.Add(project(row)); }
            }
            return result.ToArray();
        }
    }

    private static string Text(object value)
    {
        if (value == null) return null;
        var s = Regex.Replace(value.ToString(), @"[\p{Cc}\p{Cf}]", " ").Trim();
        return s.Length > 160 ? s.Substring(0, 160) : s;
    }

    private static object[] RuntimeHints()
    {
        // Read machine-wide registration only. Never start a discovered program.
        var families = new Dictionary<string, string> {
            { "Node.js", @"^Node\.js\b" },
            { "Java", @"^(Java(\(TM\))?\b|OpenJDK|Eclipse (Adoptium|Temurin)|Microsoft Build of OpenJDK|Amazon Corretto|Zulu .*JDK)" },
            { "Python", @"^Python [0-9]+\.[0-9]+(\.[0-9]+)?( \((32|64)-bit\))?$" },
            { "MySQL Server", @"^MySQL Server\b" },
            { "PostgreSQL", @"^PostgreSQL [0-9]+" },
            { "Docker Desktop", @"^Docker Desktop\b" }
        };
        var result = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        using (var machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view))
        using (var apps = machine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", false))
        {
            if (apps == null) continue;
            foreach (string id in apps.GetSubKeyNames())
            using (var app = apps.OpenSubKey(id, false))
            {
                if (app == null) continue;
                var mode = RegistryValueOptions.DoNotExpandEnvironmentNames;
                var label = app.GetValue("DisplayName", null, mode) as string;
                if (String.IsNullOrEmpty(label)) continue;
                foreach (var family in families)
                {
                    if (!Regex.IsMatch(label, family.Value, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)) continue;
                    var version = app.GetValue("DisplayVersion", null, mode) as string ?? "";
                    result.Add(Regex.IsMatch(version, @"\A\d+(\.\d+){0,3}\z") ? family.Key + " " + version : family.Key);
                    break;
                }
            }
        }
        return result.Cast<object>().ToArray();
    }

    private static string[] ActiveFamilies(int toolPid)
    {
        // Exclude the toolkit's own Node process. Return families only, never PIDs or arguments.
        var families = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            { "java.exe", "Java" }, { "javaw.exe", "Java" }, { "node.exe", "Node.js" },
            { "python.exe", "Python" }, { "pythonw.exe", "Python" }, { "mysqld.exe", "MySQL" },
            { "postgres.exe", "PostgreSQL" }, { "dockerd.exe", "Docker" }
        };
        var names = families.Keys.Select(n => "Name='" + n + "'");
        var query = "SELECT Name,ProcessId FROM Win32_Process WHERE " + String.Join(" OR ", names);
        return Read(query, row => {
            string family;
            var name = Text(row["Name"]);
            if (name == null || Convert.ToInt32(row["ProcessId"]) == toolPid) return null;
            return families.TryGetValue(name, out family) ? family : null;
        }).Where(f => f != null).Distinct().OrderBy(f => f, StringComparer.Ordinal).ToArray();
    }

    private static object Inventory(int[] ports, int toolPid)
    {
        var os = Probe("os", () => Read(
            "SELECT Caption,BuildNumber,ProductType,SystemDrive,LastBootUpTime FROM Win32_OperatingSystem",
            row => new {
                caption = Text(row["Caption"]),
                build = row["BuildNumber"] == null ? (int?)null : Convert.ToInt32(row["BuildNumber"]),
                product = row["ProductType"], drive = Text(row["SystemDrive"]),
                boot = row["LastBootUpTime"] == null ? null :
                    ManagementDateTimeConverter.ToDateTime((string)row["LastBootUpTime"]).ToUniversalTime().ToString("o")
            }).Single());
        var system = Probe("system", () => Read(
            "SELECT Manufacturer,Model,DomainRole,HypervisorPresent FROM Win32_ComputerSystem",
            row => new { maker = Text(row["Manufacturer"]), model = Text(row["Model"]),
                         role = row["DomainRole"], hypervisor = row["HypervisorPresent"] }).Single());
        var host = new {
            manufacturer = system == null ? null : system.maker,
            model = system == null ? null : system.model,
            role = system == null ? null : system.role,
            hypervisor = system == null ? null : system.hypervisor,
            productType = os == null ? null : os.product,
            os = os == null ? null : os.caption,
            build = os == null ? null : os.build,
            revision = Probe("revision", () => Registry.GetValue(
                @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion", "UBR", null) as int?),
            systemDrive = os == null ? null : os.drive,
            lastBoot = os == null ? null : os.boot,
            biosVersion = Probe("bios", () => Read("SELECT SMBIOSBIOSVersion FROM Win32_BIOS",
                row => Text(row["SMBIOSBIOSVersion"])).FirstOrDefault()),
            hotfixes = Probe("hotfixes", () => {
                var ids = Read("SELECT HotFixID FROM Win32_QuickFixEngineering", row => Text(row["HotFixID"]))
                    .Where(id => Regex.IsMatch(id ?? "", @"^KB[0-9]+$"))
                    .Distinct().OrderByDescending(id => id, StringComparer.Ordinal).ToArray();
                return new { count = ids.Length, examples = ids.Take(6).ToArray() };
            }),
            clr = Environment.Version.ToString()
        };
        var processors = Probe("cpu", () => Read(
            "SELECT NumberOfCores,VirtualizationFirmwareEnabled FROM Win32_Processor",
            row => new { cores = row["NumberOfCores"] as uint?, firmware = row["VirtualizationFirmwareEnabled"] as bool? }));
        bool hasCpu = processors != null && processors.Length > 0;
        var cpu = new {
            cores = hasCpu && processors.All(c => c.cores > 0) ? processors.Sum(c => (int)c.cores.Value) : (int?)null,
            sockets = hasCpu ? processors.Length : (int?)null,
            virtualizationFirmware = hasCpu && processors.All(c => c.firmware.HasValue)
                ? processors.All(c => c.firmware.Value) : (bool?)null
        };
        var modules = Probe("memory", () => Read(
            "SELECT Capacity,Speed FROM Win32_PhysicalMemory",
            row => new { bytes = row["Capacity"], speedMHz = row["Speed"] }).Where(m => m.bytes != null).ToArray());
        var volumes = Probe("volumes", () => Read(
            "SELECT DeviceID,Size,FreeSpace,FileSystem FROM Win32_LogicalDisk WHERE DriveType=3",
            row => new { drive = Text(row["DeviceID"]), sizeBytes = row["Size"],
                         freeBytes = row["FreeSpace"], format = Text(row["FileSystem"]) })
            .Where(v => v.sizeBytes != null && v.freeBytes != null && Regex.IsMatch(v.drive ?? "", "^[A-Z]:$")).ToArray());
        var disks = Probe("disks", () => Read("SELECT Model,Size,Status FROM Win32_DiskDrive",
            row => new { model = Text(row["Model"]), sizeBytes = row["Size"], status = Text(row["Status"]) }));
        var controllers = Probe("controllers", () => Read("SELECT Name FROM Win32_SCSIController",
            row => Text(row["Name"])).Where(n => n != null).Distinct().ToArray());
        var network = Probe("network", () => Read(
            "SELECT Name,Speed FROM Win32_NetworkAdapter WHERE NetConnectionStatus=2",
            row => new { name = Text(row["Name"]), speedBps = row["Speed"] }));
        var services = Probe("services", () => Read(
            "SELECT Name,State FROM Win32_Service WHERE Name='NTDS' OR Name='DNS' OR Name='DHCPServer'" +
            " OR Name='LanmanServer' OR Name='vmms' OR Name='W3SVC' OR Name='ClusSvc'" +
            " OR Name='MSSQLSERVER' OR Name='com.docker.service'",
            row => new { name = Text(row["Name"]), state = Text(row["State"]) }));
        var shares = Probe("shares", () => (int?)Read("SELECT Type FROM Win32_Share WHERE Type=0", row => 1).Length);
        var occupied = Probe("tcp", () => {
            var listening = IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners();
            return ports.Intersect(listening.Select(endpoint => endpoint.Port)).ToArray();
        });
        var empty = new object[0];
        return new {
            host, cpu, modules = modules ?? empty, volumes = volumes ?? empty, disks = disks ?? empty,
            controllers = controllers ?? empty, network = network ?? empty, services = services ?? empty,
            diskShares = shares, occupiedPorts = occupied, runtimeHints = Probe("runtime", RuntimeHints, empty),
            activeFamilies = Probe("processes", () => ActiveFamilies(toolPid), new string[0]),
            unavailable = missing.ToArray()
        };
    }

    private static int Main(string[] args)
    {
        int toolPid;
        if (args.Length != 3 || !int.TryParse(args[2], out toolPid) || toolPid <= 0 ||
            !Regex.IsMatch(args[0], @"^[A-Z]:$") ||
            !Regex.IsMatch(args[1], @"^\d{1,5}(,\d{1,5}){0,31}$")) return 10;
        var type = new DriveInfo(args[0]).DriveType;
        if (type != DriveType.Fixed && type != DriveType.Removable) return 12;
        var ports = args[1].Split(',').Select(s => int.Parse(s, CultureInfo.InvariantCulture)).ToArray();
        if (ports.Any(port => port < 1 || port > 65535)) return 10;
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.Write(new JavaScriptSerializer().Serialize(Inventory(ports, toolPid)));
        return 0;
    }
}
