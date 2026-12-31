using NoteSense.Tests.Helpers;
using Xunit;

namespace NoteSense.Domain.Tests;

public class FragmentTests
{
    [Fact]
    public void FragmentsKeepReportPositionsAndJoinInlineTextUntilALineBreak()
    {
        var report = Fragment.Report("p", "Title", "r", [" ", "Caption"]).ToArray();
        Assert.Equal(new Fragment("p", null, "title", "", 0, "Title"), report[0]);
        Assert.Equal(new Fragment("p", null, "report", "r", 1, "Caption"), report[1]);

        var note = Fragment.Note("p", "layer", TestNotes.Text("i", "Dol")).ToArray();
        Assert.Equal(["Dolphin", "Straße"], note.Select(f => f.Display));
        Assert.Equal(["dolphin", "strasse"], note.Select(f => f.Normal));
        Assert.Equal([0, 1], note.Select(f => f.Part));
    }
}
