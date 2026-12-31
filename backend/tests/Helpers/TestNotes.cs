namespace NoteSense.Tests.Helpers;

internal static class TestNotes
{
    public static Node Text(string id, string first) => Parse($$$"""
        {"kind":"text","id":"{{{id}}}","doc":{"type":"doc","content":[
          {"type":"ordered_list","content":[{"type":"list_item","content":[{"type":"paragraph","content":[
            {"type":"text","text":"{{{first}}}"},{"type":"text","text":"phin","marks":[{"type":"strong"}]},
            {"type":"hard_break"},{"type":"text","text":"Straße"}]}]}]}]}}
        """);
}
