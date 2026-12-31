using System.Text;

namespace NoteSense.Domain;

public record Fragment(string Page, string? Layer, string Field, string Source, int Part, string Display)
{
    public string Normal => UnicodeText.Fold(Display);

    public static IEnumerable<Fragment> Report(string page, string title, string revision, IEnumerable<string> blocks)
    {
        yield return new(page, null, "title", "", 0, title);
        int i = 0;
        foreach (var line in blocks)
        {
            if (UnicodeText.Trim(line).Length > 0) yield return new(page, null, "report", revision, i, line);
            i++;
        }
    }

    public static string NoteSource(string layer, string id) => JsonSerializer.Serialize(new[] { layer, id });
    public static IEnumerable<Fragment> Note(string page, string layer, Node item)
    {
        if (item["kind"].Str() != "text") yield break;
        string key = NoteSource(layer, item["id"].Key());
        int part = 0;
        static IEnumerable<string> Blocks(Arr children)
        {
            foreach (var child in children)
            {
                string kind = child!["type"].Str();
                if (kind is "ordered_list" or "bullet_list" or "list_item")
                {
                    foreach (var nested in Blocks(child["content"].ArrayOf())) yield return nested;
                    continue;
                }
                var line = new StringBuilder();
                foreach (var span in child["content"]?.AsArray() ?? [])
                {
                    if (span!["type"].Str() == "text") line.Append(span["text"].Str());
                    else
                    {
                        if (UnicodeText.Trim(line.ToString()).Length > 0) yield return line.ToString();
                        line.Clear();
                    }
                }
                if (UnicodeText.Trim(line.ToString()).Length > 0) yield return line.ToString();
            }
        }
        foreach (var text in Blocks(item["doc"]!["content"].ArrayOf()))
            yield return new(page, layer, "note", key, part++, text);
    }
}
