using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length != 1) return 2;

        var site = Path.GetFullPath(args[0]);
        using var window = new Form { Text = "Foliora WebView2 probe", Width = 900, Height = 700 };
        using var view = new WebView2 { Dock = DockStyle.Fill };
        using var deadline = new System.Windows.Forms.Timer { Interval = 25_000 };
        var result = 1;
        window.Controls.Add(view);
        deadline.Tick += (_, _) =>
        {
            Console.Error.WriteLine("WebView2 probe timed out.");
            window.Close();
        };
        window.Shown += async (_, _) =>
        {
            try
            {
                var browser = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(site, "profile"));
                await view.EnsureCoreWebView2Async(browser);
                Console.WriteLine("WebView2 " + browser.BrowserVersionString);
                view.CoreWebView2.SetVirtualHostNameToFolderMapping("foliora-probe.test", site, CoreWebView2HostResourceAccessKind.DenyCors);
                view.CoreWebView2.WebMessageReceived += (_, message) =>
                {
                    using var json = JsonDocument.Parse(message.WebMessageAsJson);
                    Console.WriteLine(json.RootElement);
                    if (json.RootElement.GetProperty("ok").GetBoolean()) result = 0;
                    window.Close();
                };
                view.CoreWebView2.Navigate("https://foliora-probe.test/probe.html");
            }
            catch (Exception error)
            {
                Console.Error.WriteLine(error.Message);
                window.Close();
            }
        };
        deadline.Start();
        Application.Run(window);
        return result;
    }
}
