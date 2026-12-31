using Xunit;

namespace NoteSense.Interfaces.Tests;

public class ProtocolTests
{
    [Theory]
    [InlineData("""{"name":"one","name":"two"}""")]
    [InlineData("""{"name":{"a":1,"\u0061":2}}""")]
    [InlineData("""{"name":"\u0000"}""")]
    [InlineData("""{"name":"a","author":"other"}""")]
    [InlineData("""{"name":null}""")]
    public void InputMustBeUnambiguous(string json)
    {
        var error = Assert.Throws<ProtocolException>(() => Parse(json).Fields("name")["name"].Label());
        Assert.Equal(400, error.Status);
    }

    [Fact]
    public void V2UsesArraysAndCaseSensitiveNames()
    {
        var obj = Parse("""{"format":2,"versions":[["page","a-1"]]}""").Fields("format versions");
        Assert.Equal(2, obj["format"].ReadInteger());
        Assert.Equal("a-1", obj["versions"].ArrayOf(1)[0].ArrayOf(2, 2)[1].Key());
        Assert.Equal("unsupported", Assert.Throws<ProtocolException>(() => obj.Fields("Format versions")).Code);
    }
}
