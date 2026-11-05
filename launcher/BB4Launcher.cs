// BB4 Agents launcher: a small tray app that starts BB4 Agents (via scripts\start-bb4.ps1) and
// stops it again from the tray menu. It contains no BB4 logic of its own.
//
// Build (no downloads; uses the C# compiler that ships with Windows): scripts\build-exe.ps1
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        int port = 8010;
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
        using (new Mutex(true, "BB4Agents.Launcher." + port, out created))
        {
            if (!created || Tray.IsUp(url))
            {
                return 0; // already running: the island is already at the top of the screen
            }
            string script = Path.Combine(root, "scripts", "start-bb4.ps1");
            if (!File.Exists(script))
            {
                MessageBox.Show(
                    "BB4-Agents.exe must stay in the BB4 Agents folder (next to the 'scripts' folder).\r\n\r\n" +
                    "Could not find: " + script,
                    "BB4 Agents", MessageBoxButtons.OK, MessageBoxIcon.Error);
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
    private readonly string root;

    // BB4's exit code after Quit BB4 (backend/bb4/api/shutdown.py, passed on by start-bb4.ps1):
    // closed on purpose, so the launcher just goes too, without "BB4 stopped unexpectedly".
    private const int QuitExitCode = 10;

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
        this.root = root;
        this.background = background;
        islandOn = Setting(root, "BB4_ISLAND") != "off";

        ContextMenuStrip menu = new ContextMenuStrip();
        menu.Items.Add("Quit BB4 Agents", null, delegate { Quit(); });

        icon = new NotifyIcon();
        icon.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        icon.Text = "BB4: starting...";
        icon.ContextMenuStrip = menu;
        icon.Visible = true;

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
            icon.ShowBalloonTip(3000, "BB4 Agents", "Starting BB4 Agents. The first start can take a moment.", ToolTipIcon.Info);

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

    private void Poll()
    {
        if (server.HasExited)
        {
            timer.Stop();
            if (server.ExitCode == QuitExitCode) // Quit BB4 in the island: everything is closing
            {
                StopLeftovers();
                Shutdown();
                return;
            }
            string text;
            lock (output) text = output.ToString().Trim();
            MessageBox.Show(
                (up ? "BB4 stopped unexpectedly." : "BB4 could not start.") +
                "\r\n\r\n" + (text.Length > 0 ? text : "(no details)") +
                "\r\n\r\nTip: double-click BB4.bat to see the full messages.",
                "BB4 Agents", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Shutdown();
            return;
        }
        if (up)
        {
            if (!opened)
            {
                opened = true;
                icon.Text = "BB4 Agents is running";
                // BB says hello at the top of the screen; there is no browser page in this copy.
                if (!background && !islandOn)
                    icon.ShowBalloonTip(4000, "BB4 Agents is running", "The island is off (BB4_ISLAND=off), so there is nothing to show.",
                                        ToolTipIcon.Warning);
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

    // The tray's Quit: like Quit BB4 in the island. BB4 is asked to close (start-bb4.ps1 then
    // closes the island and ends); whatever is still running after a few seconds is stopped, and
    // then anything of the island left over.
    private void Quit()
    {
        timer.Stop();
        icon.Visible = false;
        try
        {
            if (!server.HasExited)
            {
                AskToQuit(url);
                if (!server.WaitForExit(8000))
                {
                    // Stops PowerShell and everything it started (BB4's server, the island).
                    Process kill = Process.Start(new ProcessStartInfo("taskkill", "/PID " + server.Id + " /T /F")
                        { CreateNoWindow = true, UseShellExecute = false });
                    if (kill != null) kill.WaitForExit(5000);
                }
            }
        }
        catch { /* already gone */ }
        StopLeftovers();
        Shutdown();
    }

    /** POST /api/app/quit, with the header only BB4's own island and launcher send. */
    private static void AskToQuit(string baseUrl)
    {
        try
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/app/quit");
            req.Method = "POST";
            req.Headers.Add("X-BB4-Quit", "yes");
            req.ContentLength = 0;
            req.Timeout = 3000;
            req.Proxy = null;
            using (req.GetResponse()) { }
        }
        catch { /* not answering: the hard stop after it takes over */ }
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);

    private const uint ProcessQueryLimitedInformation = 0x1000;

    /** The full path of a running program, or null (gone, or not ours to see). */
    private static string ImagePath(int pid)
    {
        IntPtr process = OpenProcess(ProcessQueryLimitedInformation, false, pid);
        if (process == IntPtr.Zero) return null;
        try
        {
            StringBuilder name = new StringBuilder(1024);
            int size = name.Capacity;
            return QueryFullProcessImageName(process, 0, name, ref size) ? name.ToString(0, size) : null;
        }
        finally
        {
            CloseHandle(process);
        }
    }

    // Any of the island's Electron processes still running (its window, GPU, pages, audio...):
    // only electron.exe from this BB4 Agents folder, never another app's.
    private void StopLeftovers()
    {
        string island = Path.Combine(root, "island") + Path.DirectorySeparatorChar;
        foreach (Process p in Process.GetProcessesByName("electron"))
        {
            try
            {
                string image = ImagePath(p.Id);
                if (image != null && image.StartsWith(island, StringComparison.OrdinalIgnoreCase)) p.Kill();
            }
            catch { /* already gone */ }
            finally
            {
                p.Dispose();
            }
        }
    }

    private void Shutdown()
    {
        icon.Visible = false;
        icon.Dispose();
        ExitThread();
    }
}
