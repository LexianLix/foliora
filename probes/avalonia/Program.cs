using System.Diagnostics;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using Avalonia.Threading;
using Microsoft.Data.Sqlite;
using Pdf = UglyToad.PdfPig.PdfDocument;
using PDFtoImage;
using SkiaSharp;

if (args.Length != 1) return 2;
var source = Path.GetFullPath(args[0]);
var timer = Stopwatch.StartNew();
using var pdf = Pdf.Open(source);
var first = pdf.GetPage(1);
var glyph = first.Letters.First().GlyphRectangle;
using var file = File.OpenRead(source);
using var raster = Conversion.ToImage(file, 0, leaveOpen: true);
var firstMs = timer.ElapsedMilliseconds;
using var bitmap = raster.Encode(SKEncodedImageFormat.Png, 100);
using var lastRaster = Conversion.ToImage(file, pdf.NumberOfPages - 1, leaveOpen: true);
_ = pdf.GetPage(pdf.NumberOfPages).Letters.Count;
var lastMs = timer.ElapsedMilliseconds - firstMs;
if (raster.Width <= 0 || glyph.Width <= 0 || lastRaster.Width <= 0) return 3;

using var db = new SqliteConnection("Data Source=:memory:");
db.Open();
using var query = db.CreateCommand();
query.CommandText = "CREATE VIRTUAL TABLE docs USING fts5(body); INSERT INTO docs VALUES ('local research');";
query.ExecuteNonQuery();
query.CommandText = "SELECT count(*) FROM docs WHERE docs MATCH 'research';";
if (Convert.ToInt32(query.ExecuteScalar()) != 1) return 4;

ProbeWindow.Image = bitmap.ToArray();
ProbeWindow.BoundsFromPdf = new Rect(glyph.Left, first.Height - glyph.Top, glyph.Width, glyph.Height);
ProbeWindow.PageSize = new Size(first.Width, first.Height);
Console.WriteLine($"pages={pdf.NumberOfPages} bitmap={raster.Width}x{raster.Height} first_ms={firstMs} last_ms={lastMs} glyph={glyph} fts5=1");
return AppBuilder.Configure<ProbeWindow>().UsePlatformDetect()
    .StartWithClassicDesktopLifetime(Array.Empty<string>());

public sealed class ProbeWindow : Application
{
    internal static byte[] Image = [];
    internal static Rect BoundsFromPdf;
    internal static Size PageSize;

    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is not IClassicDesktopStyleApplicationLifetime lifetime) return;
        using var stream = new MemoryStream(Image);
        var image = new Bitmap(stream);
        const double scale = 0.7;
        var canvas = new Canvas { Width = PageSize.Width * scale, Height = PageSize.Height * scale };
        canvas.Children.Add(new Image { Source = image, Width = canvas.Width, Height = canvas.Height });
        var mark = new Border {
            Width = BoundsFromPdf.Width * scale, Height = BoundsFromPdf.Height * scale,
            Background = new SolidColorBrush(Color.FromUInt32(0x80FFD64D))
        };
        Canvas.SetLeft(mark, BoundsFromPdf.X * scale);
        Canvas.SetTop(mark, BoundsFromPdf.Y * scale);
        canvas.Children.Add(mark);
        var window = new Window { Title = "Foliora Avalonia PDF probe", Content = canvas, Width = 520, Height = 680 };
        window.Opened += (_, _) => DispatcherTimer.RunOnce(() =>
        {
            Console.WriteLine("Avalonia window opened; PDF raster and glyph rectangle composed.");
            window.Close();
        }, TimeSpan.FromMilliseconds(700));
        lifetime.MainWindow = window;
        base.OnFrameworkInitializationCompleted();
    }
}
