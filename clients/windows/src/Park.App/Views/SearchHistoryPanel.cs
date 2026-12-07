using System.IO;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Park.App.Shell;
using Park.Core.Configuration;
using Park.Core.Localization;

namespace Park.App.Views;

internal static class SearchHistoryPanel
{
    internal static FrameworkElement Create(MainWindow window, string? category, string keyword, IEnumerable<string> domains)
    {
        var settings = AppSettings.Instance;
        var panel = new StackPanel { Spacing = 8 };
        var scope = new ComboBox { Header = L.Tr("内容分类") };
        scope.Items.Add(new ComboBoxItem { Content = L.Tr("全部分类"), Tag = "" });
        foreach (var value in domains.Append(category ?? "").Where(s => s.Length > 0).Distinct().Order())
            scope.Items.Add(new ComboBoxItem { Content = L.DomainDisplayName(value), Tag = value });
        scope.SelectedItem = scope.Items.Cast<ComboBoxItem>().First(item => (string)item.Tag == (category ?? ""));
        panel.Children.Add(scope);
        var input = new AutoSuggestBox { Text = keyword, PlaceholderText = L.Tr("搜索"), QueryIcon = new SymbolIcon(Symbol.Find) };
        AutomationProperties.SetName(input, L.Tr("搜索"));
        panel.Children.Add(input);
        var error = new TextBlock { Visibility = Visibility.Collapsed };
        panel.Children.Add(error);
        var list = new StackPanel { Spacing = 4 };
        var history = new Expander { Header = L.Tr("搜索历史"), Content = list, IsExpanded = keyword.Length == 0 };
        panel.Children.Add(history);
        void Failed()
        {
            error.Text = L.Tr("保存失败，请重试");
            error.Visibility = Visibility.Visible;
        }
        async Task Edit(AppSettings.SearchHistoryChange edit, string term = "")
        {
            try
            {
                await settings.ChangeSearchHistoryAsync(category,edit,term);
                error.Visibility = Visibility.Collapsed;
                Refresh();
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException) { Failed(); }
        }
        void Refresh()
        {
            list.Children.Clear();
            IReadOnlyList<string> terms;
            try { terms = settings.SearchTerms(category); }
            catch (InvalidDataException) { Failed(); return; }
            input.ItemsSource = terms;
            history.Visibility = terms.Count == 0 ? Visibility.Collapsed : Visibility.Visible;
            foreach (var word in terms)
            {
                var row = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
                var use = new Button { Content = word };
                use.Click += (_, _) => window.SearchAcrossSources(word,category);
                var remove = new Button { Content = new SymbolIcon(Symbol.Delete) };
                AutomationProperties.SetName(remove,L.Tr("删除") + " " + word);
                remove.Click += async (_, _) => await Edit(AppSettings.SearchHistoryChange.Remove,word);
                row.Children.Add(use);
                row.Children.Add(remove);
                list.Children.Add(row);
            }
            if (terms.Count == 0) return;
            var clear = new Button { Content = L.Tr("清空") };
            clear.Click += async (_, _) => await Edit(AppSettings.SearchHistoryChange.Clear);
            list.Children.Add(clear);
        }
        scope.SelectionChanged += (_, _) =>
        {
            if (scope.SelectedItem is ComboBoxItem item && item.Tag is string value && value != (category ?? ""))
                window.SearchAcrossSources("",value.Length == 0 ? null : value);
        };
        input.QuerySubmitted += (_, args) =>
        {
            var word = (args.ChosenSuggestion as string ?? args.QueryText).Trim();
            if (word.Length > 0) window.SearchAcrossSources(word,category);
        };
        Refresh();
        if (keyword.Length > 0) _ = Edit(AppSettings.SearchHistoryChange.Remember,keyword);
        return panel;
    }
}
