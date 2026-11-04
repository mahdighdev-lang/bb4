// BB4 launcher: a small tray app that starts BB4 (via scripts\start-bb4.ps1), opens it in the
// browser and stops it again from the tray menu. It contains no BB4 logic of its own.
//
// Build (no downloads; uses the C# compiler that ships with Windows): scripts\build-exe.ps1
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        int port = 8000;
        // --background: started at sign-in (the island's "Start BB4 with Windows"): run BB4 and the
        // island, but don't open the browser.
        bool background = Array.IndexOf(args, "--background") >= 0;
        for (int i = 0; i < args.Length - 1; i++)
        {
            int p;
            if ((args[i] == "--port" || args[i] == "-Port") && int.TryParse(args[i + 1], out p) && p > 0 && p < 65536)
                port = p;
        }
        string url = "http://127.0.0.1:" + port;

        bool created;
        using (new Mutex(true, "BB4.Launcher." + port, out created))
        {
            if (!created || Tray.IsUp(url))
            {
                // already running: just show it (with the island, it's already showing at the top)
                if (!background && Tray.Setting(root, "BB4_ISLAND") == "off") Tray.OpenBrowser(url);
                return 0;
            }
            string script = Path.Combine(root, "scripts", "start-bb4.ps1");
            if (!File.Exists(script))
            {
                MessageBox.Show(
                    "BB4.exe must stay in the BB4 project folder (next to the 'scripts' folder).\r\n\r\n" +
                    "Could not find: " + script,
                    "BB4", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
            Application.EnableVisualStyles();
            Application.Run(new Tray(root, script, port, url, background));
            return 0;
        }
    }
}

internal sealed class Tray : ApplicationContext
{
    private readonly NotifyIcon icon;
    private readonly Process server;
    private readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
    private readonly StringBuilder output = new StringBuilder();
    private readonly string url;
    private readonly DateTime started = DateTime.UtcNow;
    private volatile bool up;
    private bool opened;
    private bool checking;
    private readonly bool background;
    private readonly bool islandOn;

    // A setting from the environment or BB4's .env, as start-bb4.ps1 reads it.
    internal static string Setting(string root, string name)
    {
        string value = Environment.GetEnvironmentVariable(name);
        if (!string.IsNullOrEmpty(value)) return value.Trim().ToLowerInvariant();
        try
        {
            foreach (string line in File.ReadAllLines(Path.Combine(root, ".env")))
            {
                int eq = line.IndexOf('=');
                if (eq > 0 && line.Substring(0, eq).Trim() == name)
                    return line.Substring(eq + 1).Trim().Trim('"', '\'').ToLowerInvariant();
            }
        }
        catch { /* no .env */ }
        return null;
    }

    public Tray(string root, string script, int port, string url, bool background)
    {
        this.url = url;
        this.background = background;
        islandOn = Setting(root, "BB4_ISLAND") != "off";

        ContextMenuStrip menu = new ContextMenuStrip();
        menu.Items.Add("Open BB4", null, delegate { OpenBrowser(url); });
        menu.Items.Add("Quit BB4", null, delegate { Quit(); });

        icon = new NotifyIcon();
        icon.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        icon.Text = "BB4: starting...";
        icon.ContextMenuStrip = menu;
        icon.Visible = true;
        icon.DoubleClick += delegate { OpenBrowser(url); };

        ProcessStartInfo psi = new ProcessStartInfo();
        psi.FileName = "powershell.exe";
        psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + script +
                        "\" -NoBrowser -Port " + port;
        psi.WorkingDirectory = root;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        server = new Process();
        server.StartInfo = psi;
        DataReceivedEventHandler collect = delegate(object s, DataReceivedEventArgs e)
        {
            if (e.Data == null) return;
            lock (output)
            {
                output.AppendLine(e.Data);
                if (output.Length > 4000) output.Remove(0, output.Length - 4000);
            }
        };
        server.OutputDataReceived += collect;
        server.ErrorDataReceived += collect;
        server.Start();
        server.BeginOutputReadLine();
        server.BeginErrorReadLine();

        if (!background)
            icon.ShowBalloonTip(3000, "BB4", "Starting BB4. The first start can take a moment.", ToolTipIcon.Info);

        timer.Interval = 700;
        timer.Tick += delegate { Poll(); };
        timer.Start();
    }

    internal static bool IsUp(string baseUrl)
    {
        try
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/health");
            req.Timeout = 800;
            req.Proxy = null;
            using (HttpWebResponse res = (HttpWebResponse)req.GetResponse())
                return (int)res.StatusCode == 200;
        }
        catch
        {
            return false;
        }
    }

    internal static void OpenBrowser(string target)
    {
        try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); }
        catch { /* no default browser: nothing more to do */ }
    }

    private void Poll()
    {
        if (server.HasExited)
        {
            timer.Stop();
            string text;
            lock (output) text = output.ToString().Trim();
            MessageBox.Show(
                (up ? "BB4 stopped unexpectedly." : "BB4 could not start.") +
                "\r\n\r\n" + (text.Length > 0 ? text : "(no details)") +
                "\r\n\r\nTip: double-click BB4.bat to see the full messages.",
                "BB4", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Shutdown();
            return;
        }
        if (up)
        {
            if (!opened)
            {
                opened = true;
                icon.Text = "BB4 is running";
                // With the island, BB says hello at the top of the screen instead, and the browser
                // page opens from the island or this icon's menu. Without it, the browser is the way in.
                if (!background && !islandOn)
                {
                    icon.ShowBalloonTip(2500, "BB4 is ready", "Right-click this icon to open or quit.",
                                        ToolTipIcon.Info);
                    OpenBrowser(url);
                }
            }
            return;
        }
        if ((DateTime.UtcNow - started).TotalMinutes > 15)
        {
            Quit();
            return;
        }
        if (checking) return;
        checking = true;
        ThreadPool.QueueUserWorkItem(delegate
        {
            if (IsUp(url)) up = true;
            checking = false;
        });
    }

    private void Quit()
    {
        timer.Stop();
        try
        {
            if (!server.HasExited)
            {
                // Stops PowerShell and the BB4 server it started.
                Process kill = Process.Start(new ProcessStartInfo("taskkill", "/PID " + server.Id + " /T /F")
                    { CreateNoWindow = true, UseShellExecute = false });
                if (kill != null) kill.WaitForExit(5000);
            }
        }
        catch { /* already gone */ }
        Shutdown();
    }

    private void Shutdown()
    {
        icon.Visible = false;
        icon.Dispose();
        ExitThread();
    }
}
