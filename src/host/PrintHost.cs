// Optional foreground-only adapter. Never called by a service, recovery or proof job.
using System;
using System.Drawing;
using System.Drawing.Printing;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static class PrintHost {
    public sealed class Ticket {
        public string printer { get; set; }
        public string id { get; set; }
        public string text { get; set; }
        public int widthMm { get; set; }
        public int heightMm { get; set; }
        public float xMm { get; set; }
        public float yMm { get; set; }
    }
    private static int Units(float mm) { return (int)Math.Round(mm * 100.0 / 25.4); }
    public static int Main(string[] args) {
        try {
            if (args.Length != 1 || args[0] != "confirmed" || !Environment.UserInteractive ||
                WindowsIdentity.GetCurrent().IsSystem || !Console.IsInputRedirected) return 3;
            Console.InputEncoding = Encoding.UTF8;
            var line = Console.ReadLine();
            if (String.IsNullOrEmpty(line) || line.Length > 2048) return 3;
            var t = new JavaScriptSerializer().Deserialize<Ticket>(line);
            if (String.IsNullOrWhiteSpace(t.printer) || t.printer.Length > 120 ||
                Regex.IsMatch(t.printer, @"[\\/:*?""<>|\p{C}]|pdf|xps|fax|onenote", RegexOptions.IgnoreCase) ||
                !Regex.IsMatch(t.id, @"^[a-zA-Z0-9_-]{1,64}$") ||
                !Regex.IsMatch(t.text, @"^[\p{L}\p{N} _.-]{1,32}$") ||
                t.widthMm < 20 || t.widthMm > 300 || t.heightMm < 20 || t.heightMm > 300 ||
                !(Math.Abs(t.xMm) <= 10 && Math.Abs(t.yMm) <= 10)) return 3;
            using (var doc = new PrintDocument()) {
                doc.PrinterSettings.PrinterName = t.printer;
                if (!doc.PrinterSettings.IsValid || !String.Equals(doc.PrinterSettings.PrinterName, t.printer, StringComparison.Ordinal)) return 4;
                doc.DocumentName = "Onsite " + t.id;
                doc.PrintController = new StandardPrintController();
                doc.PrinterSettings.Copies = 1;
                doc.PrinterSettings.PrintToFile = false;
                doc.DefaultPageSettings.Margins = new Margins(0,0,0,0);
                doc.DefaultPageSettings.PaperSize = new PaperSize("Label",Units(t.widthMm),Units(t.heightMm));
                doc.PrintPage += delegate(object sender, PrintPageEventArgs e) {
                    using (var face = new Font("Segoe UI",10,FontStyle.Regular))
                    using (var fmt = new StringFormat()) {
                        fmt.Alignment = fmt.LineAlignment = StringAlignment.Center;
                        var area = new RectangleF(Units(t.xMm),Units(t.yMm),Units(t.widthMm),Units(t.heightMm));
                        var size = e.Graphics.MeasureString(t.text,face);
                        if (size.Width > area.Width || size.Height > area.Height) { e.Cancel = true; throw new InvalidOperationException(); }
                        e.Graphics.DrawString(t.text,face,Brushes.Black,area,fmt);
                        e.HasMorePages = false;
                    }
                };
                doc.Print();
            }
            return 0;
        } catch { return 2; }
    }
}
