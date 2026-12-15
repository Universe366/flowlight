using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace FlowlightUninstallerUi
{
    internal static class Program
    {
        [STAThread]
        public static int Main(string[] args)
        {
            var installDir = InstallDirFromArgs(args) ?? AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            var inner = FindInner(installDir);

            if (args.Any(a => string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase)))
            {
                return RunSilent(inner, args);
            }

            var app = new System.Windows.Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            app.Run(new UninstallerWindow(installDir, inner));
            return 0;
        }

        internal static string FindInner(string installDir)
        {
            var baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            var candidates = new[]
            {
                Path.Combine(installDir, "resources", "uninstall-helper.bin"),
                Path.Combine(installDir, "Uninstall 流光.inner.exe"),
                Path.Combine(baseDir, "resources", "uninstall-helper.bin"),
                Path.Combine(baseDir, "Uninstall 流光.inner.exe")
            };
            foreach (var candidate in candidates)
            {
                if (File.Exists(candidate)) return candidate;
            }
            return candidates[0];
        }

        internal static string InstallDirFromArgs(string[] args)
        {
            foreach (var arg in args)
            {
                if (arg.StartsWith("_?=", StringComparison.OrdinalIgnoreCase))
                {
                    return arg.Substring(3).Trim().Trim('"').TrimEnd('\\');
                }
            }
            return null;
        }

        private static int RunSilent(string inner, string[] args)
        {
            string copy = null;
            try
            {
                if (!File.Exists(inner)) return 1;
                copy = Path.Combine(Path.GetTempPath(), "flowlight-old-uninstaller-" + Guid.NewGuid().ToString("N") + ".exe");
                File.Copy(inner, copy, true);
                var psi = new ProcessStartInfo
                {
                    FileName = copy,
                    Arguments = string.Join(" ", args),
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                using (var process = Process.Start(psi))
                {
                    if (process == null) return 1;
                    process.WaitForExit();
                    return process.ExitCode;
                }
            }
            catch
            {
                return 1;
            }
            finally
            {
                if (copy != null)
                {
                    try { File.Delete(copy); } catch { }
                }
            }
        }
    }

    internal sealed class UninstallerWindow : Window
    {
        private const double Corner = 36;
        private readonly Brush _bg = Gradient("#F8F9FF", "#E9EDFF");
        private readonly Brush _panel = Gradient("#F0EEFF", "#D9E0FF");
        private readonly Brush _card = Gradient("#FFFFFF", "#F5F7FF");
        private readonly Brush _text = Brush("#171A33");
        private readonly Brush _muted = Brush("#626A8A");
        private readonly Brush _accent = Brush("#5B5BFF");
        private readonly string _installDir;
        private readonly string _inner;
        private readonly CheckBox _deleteData = new CheckBox();
        private readonly TextBlock _status = new TextBlock();
        private readonly Button _uninstallButton = new Button();
        private readonly Button _cancelButton = new Button();

        public UninstallerWindow(string installDir, string inner)
        {
            _installDir = installDir;
            _inner = inner;
            Title = "卸载 流光";
            Width = 860;
            Height = 540;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            FontFamily = new FontFamily("Microsoft YaHei UI");
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
            UseLayoutRounding = true;

            var root = new Border
            {
                Margin = new Thickness(22),
                CornerRadius = new CornerRadius(Corner),
                Background = _bg,
                BorderBrush = Brush("#FFFFFF"),
                BorderThickness = new Thickness(1.5),
                ClipToBounds = true
            };
            var layout = new Grid();
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(290) });
            layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            root.Child = layout;

            var brand = BuildBrandPanel();
            Grid.SetColumn(brand, 0);
            layout.Children.Add(brand);

            var content = new Border
            {
                Background = _card,
                CornerRadius = new CornerRadius(0, Corner, Corner, 0),
                Padding = new Thickness(42, 34, 38, 30)
            };
            Grid.SetColumn(content, 1);
            layout.Children.Add(content);

            var stack = new StackPanel { Margin = new Thickness(0, 10, 0, 0) };
            content.Child = stack;
            stack.Children.Add(new TextBlock { Text = "卸载 流光", Foreground = _text, FontSize = 30, FontWeight = FontWeights.Bold });
            stack.Children.Add(new TextBlock
            {
                Text = "将移除程序文件、快捷方式和系统注册信息。",
                Foreground = _muted,
                FontSize = 14,
                Margin = new Thickness(0, 10, 0, 0)
            });
            stack.Children.Add(new TextBlock
            {
                Text = "个人数据包括设置、资料库、笔记、任务、白板、中转站、缓存和登录状态。",
                Foreground = _muted,
                FontSize = 13,
                LineHeight = 22,
                Margin = new Thickness(0, 28, 0, 0)
            });
            _deleteData.Content = "同时删除个人数据（彻底清理）";
            _deleteData.IsChecked = true;
            _deleteData.Style = CheckBoxStyle();
            _deleteData.Foreground = _text;
            _deleteData.FontSize = 13;
            _deleteData.Margin = new Thickness(0, 14, 0, 0);
            _deleteData.Cursor = Cursors.Hand;
            stack.Children.Add(_deleteData);
            stack.Children.Add(new TextBlock
            {
                Text = "取消勾选可保留个人数据；之后重新安装流光时仍可继续使用。",
                Foreground = _muted,
                FontSize = 12,
                Margin = new Thickness(0, 10, 0, 0)
            });
            _status.Text = "";
            _status.Foreground = _accent;
            _status.FontSize = 13;
            _status.Margin = new Thickness(0, 18, 0, 0);
            stack.Children.Add(_status);

            var footer = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 32, 0, 0) };
            _cancelButton.Content = "取消";
            _cancelButton.Style = ButtonStyle(false);
            _cancelButton.Height = 44;
            _cancelButton.MinWidth = 92;
            _cancelButton.Margin = new Thickness(0, 0, 10, 0);
            _cancelButton.Click += (s, e) => Close();
            _uninstallButton.Content = "卸载";
            _uninstallButton.Style = ButtonStyle(true);
            _uninstallButton.Height = 44;
            _uninstallButton.MinWidth = 116;
            _uninstallButton.Click += async (s, e) => await StartUninstallAsync();
            footer.Children.Add(_cancelButton);
            footer.Children.Add(_uninstallButton);
            stack.Children.Add(footer);

            Content = root;
            PreviewKeyDown += (s, e) => { if (e.Key == Key.Escape) Close(); };
        }

        private Border BuildBrandPanel()
        {
            var panel = new Border
            {
                Background = _panel,
                CornerRadius = new CornerRadius(Corner, 0, 0, Corner),
                BorderBrush = Brush("#D9DEFF"),
                BorderThickness = new Thickness(0, 0, 1, 0)
            };
            panel.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) { try { DragMove(); } catch { } } };
            var grid = new Grid();
            panel.Child = grid;
            var stack = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(38, 0, 30, 30) };
            var icon = new Image
            {
                Source = LoadBitmap("app-icon.png"),
                Width = 92,
                Height = 92,
                HorizontalAlignment = HorizontalAlignment.Left
            };
            RenderOptions.SetBitmapScalingMode(icon, BitmapScalingMode.HighQuality);
            stack.Children.Add(icon);
            stack.Children.Add(new TextBlock { Text = "流光", Foreground = _text, FontSize = 38, FontWeight = FontWeights.Bold, Margin = new Thickness(0, 22, 0, 0) });
            stack.Children.Add(new TextBlock { Text = "FLOWLIGHT", Foreground = _accent, FontSize = 11, FontWeight = FontWeights.SemiBold, Margin = new Thickness(3, 2, 0, 0) });
            stack.Children.Add(new TextBlock { Text = "网页、字幕与笔记的\n随身工作台", Foreground = Brush("#3F456B"), FontSize = 15, LineHeight = 25, Margin = new Thickness(0, 24, 0, 0) });
            grid.Children.Add(stack);
            grid.Children.Add(new TextBlock
            {
                Text = "FLOWLIGHT  ·  UNINSTALL",
                Foreground = Brush("#7A82AA"),
                FontSize = 10,
                VerticalAlignment = VerticalAlignment.Bottom,
                Margin = new Thickness(40, 0, 0, 28)
            });
            return panel;
        }

        private async Task StartUninstallAsync()
        {
            _uninstallButton.IsEnabled = false;
            _cancelButton.IsEnabled = false;
            _deleteData.IsEnabled = false;
            _status.Text = "正在卸载流光，请稍候…";
            try
            {
                if (!File.Exists(_inner))
                {
                    throw new InvalidOperationException("找不到卸载程序组件。");
                }
                var keepData = _deleteData.IsChecked != true;
                var args = "/S" + (keepData ? " --keep-data" : "") + " _?=" + _installDir;
                var exit = 0;
                await Task.Run(() =>
                {
                    string copy = Path.Combine(Path.GetTempPath(), "flowlight-uninstall-" + Guid.NewGuid().ToString("N") + ".exe");
                    try
                    {
                        File.Copy(_inner, copy, true);
                        var psi = new ProcessStartInfo
                        {
                            FileName = copy,
                            Arguments = args,
                            UseShellExecute = false,
                            CreateNoWindow = true,
                            WindowStyle = ProcessWindowStyle.Hidden
                        };
                        using (var process = Process.Start(psi))
                        {
                            if (process == null) { exit = 1; return; }
                            process.WaitForExit();
                            exit = process.ExitCode;
                        }
                    }
                    catch
                    {
                        exit = 1;
                    }
                    finally
                    {
                        try { File.Delete(copy); } catch { }
                    }
                });
                if (exit != 0)
                {
                    throw new InvalidOperationException("卸载程序返回错误码 " + exit + "。");
                }
                var baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
                if (string.Equals(baseDir, _installDir.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
                {
                    try
                    {
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = "cmd.exe",
                            Arguments = "/c ping 127.0.0.1 -n 4 >nul & rmdir /s /q \"" + _installDir + "\"",
                            UseShellExecute = false,
                            CreateNoWindow = true,
                            WindowStyle = ProcessWindowStyle.Hidden
                        });
                    }
                    catch { }
                }
                Close();
            }
            catch (Exception ex)
            {
                _status.Text = "卸载没有完成：" + ex.Message;
                _uninstallButton.IsEnabled = true;
                _cancelButton.IsEnabled = true;
                _deleteData.IsEnabled = true;
            }
        }

        private static Brush Brush(string hex)
        {
            var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));
            brush.Freeze();
            return brush;
        }

        private static Brush Gradient(string from, string to)
        {
            var brush = new LinearGradientBrush { StartPoint = new Point(0, 0), EndPoint = new Point(1, 1) };
            brush.GradientStops.Add(new GradientStop((Color)ColorConverter.ConvertFromString(from), 0));
            brush.GradientStops.Add(new GradientStop((Color)ColorConverter.ConvertFromString(to), 1));
            brush.Freeze();
            return brush;
        }

        private static BitmapImage LoadBitmap(string name)
        {
            var asm = Assembly.GetExecutingAssembly();
            var resource = asm.GetManifestResourceNames().FirstOrDefault(n => n.EndsWith(name, StringComparison.OrdinalIgnoreCase));
            if (resource == null) return null;
            using (var stream = asm.GetManifestResourceStream(resource))
            {
                var image = new BitmapImage();
                image.BeginInit();
                image.CacheOption = BitmapCacheOption.OnLoad;
                image.StreamSource = stream;
                image.EndInit();
                image.Freeze();
                return image;
            }
        }

        private static Style ButtonStyle(bool primary)
        {
            var style = new Style(typeof(Button));
            var border = new FrameworkElementFactory(typeof(Border));
            border.SetValue(Border.CornerRadiusProperty, new CornerRadius(14));
            border.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            border.SetBinding(Border.BackgroundProperty, new System.Windows.Data.Binding("Background") { RelativeSource = System.Windows.Data.RelativeSource.TemplatedParent });
            border.SetBinding(Border.BorderBrushProperty, new System.Windows.Data.Binding("BorderBrush") { RelativeSource = System.Windows.Data.RelativeSource.TemplatedParent });
            border.SetBinding(Border.PaddingProperty, new System.Windows.Data.Binding("Padding") { RelativeSource = System.Windows.Data.RelativeSource.TemplatedParent });
            var presenter = new FrameworkElementFactory(typeof(ContentPresenter));
            presenter.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            presenter.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            border.AppendChild(presenter);
            style.Setters.Add(new Setter(Control.TemplateProperty, new ControlTemplate(typeof(Button)) { VisualTree = border }));
            style.Setters.Add(new Setter(Control.CursorProperty, Cursors.Hand));
            style.Setters.Add(new Setter(Control.FontFamilyProperty, new FontFamily("Microsoft YaHei UI")));
            style.Setters.Add(new Setter(Control.FontSizeProperty, 14.0));
            style.Setters.Add(new Setter(Control.FontWeightProperty, FontWeights.SemiBold));
            style.Setters.Add(new Setter(Control.PaddingProperty, new Thickness(20, 0, 20, 0)));
            if (primary)
            {
                style.Setters.Add(new Setter(Control.BackgroundProperty, Gradient("#7B78FF", "#4F5BFF")));
                style.Setters.Add(new Setter(Control.ForegroundProperty, Brushes.White));
                style.Setters.Add(new Setter(Control.BorderBrushProperty, Brush("#6C68FF")));
            }
            else
            {
                style.Setters.Add(new Setter(Control.BackgroundProperty, Brush("#FFFFFF")));
                style.Setters.Add(new Setter(Control.ForegroundProperty, Brush("#242847")));
                style.Setters.Add(new Setter(Control.BorderBrushProperty, Brush("#D9DEEF")));
            }
            var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            hover.Setters.Add(new Setter(Control.BackgroundProperty, primary ? Gradient("#8C89FF", "#5C68FF") : Brush("#F0F2FF")));
            hover.Setters.Add(new Setter(Control.BorderBrushProperty, primary ? Brush("#7C84FF") : Brush("#BFC8EA")));
            style.Triggers.Add(hover);
            var pressed = new Trigger { Property = Button.IsPressedProperty, Value = true };
            pressed.Setters.Add(new Setter(Control.BackgroundProperty, primary ? Gradient("#6B68FF", "#3F4BE6") : Brush("#E6EAFF")));
            style.Triggers.Add(pressed);
            return style;
        }

        private static Style CheckBoxStyle()
        {
            var style = new Style(typeof(CheckBox));
            var panel = new FrameworkElementFactory(typeof(StackPanel));
            panel.SetValue(StackPanel.OrientationProperty, Orientation.Horizontal);
            var box = new FrameworkElementFactory(typeof(Border));
            box.Name = "box";
            box.SetValue(FrameworkElement.WidthProperty, 18.0);
            box.SetValue(FrameworkElement.HeightProperty, 18.0);
            box.SetValue(Border.CornerRadiusProperty, new CornerRadius(6));
            box.SetValue(Border.BackgroundProperty, Brush("#FFFFFF"));
            box.SetValue(Border.BorderBrushProperty, Brush("#CDD4EC"));
            box.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            box.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            box.SetValue(FrameworkElement.MarginProperty, new Thickness(0, 0, 10, 0));
            var tick = new FrameworkElementFactory(typeof(TextBlock));
            tick.Name = "tick";
            tick.SetValue(TextBlock.TextProperty, "✓");
            tick.SetValue(TextBlock.ForegroundProperty, Brushes.White);
            tick.SetValue(TextBlock.FontSizeProperty, 12.0);
            tick.SetValue(TextBlock.FontWeightProperty, FontWeights.Bold);
            tick.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            tick.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            tick.SetValue(UIElement.VisibilityProperty, Visibility.Collapsed);
            box.AppendChild(tick);
            var content = new FrameworkElementFactory(typeof(ContentPresenter));
            content.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            panel.AppendChild(box);
            panel.AppendChild(content);
            var template = new ControlTemplate(typeof(CheckBox)) { VisualTree = panel };
            var checkedTrigger = new Trigger { Property = CheckBox.IsCheckedProperty, Value = true };
            checkedTrigger.Setters.Add(new Setter(Border.BackgroundProperty, Brush("#5B5BFF")) { TargetName = "box" });
            checkedTrigger.Setters.Add(new Setter(Border.BorderBrushProperty, Brush("#5B5BFF")) { TargetName = "box" });
            checkedTrigger.Setters.Add(new Setter(UIElement.VisibilityProperty, Visibility.Visible) { TargetName = "tick" });
            template.Triggers.Add(checkedTrigger);
            style.Setters.Add(new Setter(Control.TemplateProperty, template));
            style.Setters.Add(new Setter(Control.ForegroundProperty, Brush("#242847")));
            style.Setters.Add(new Setter(Control.FontSizeProperty, 13.0));
            style.Setters.Add(new Setter(Control.CursorProperty, Cursors.Hand));
            return style;
        }
    }
}
