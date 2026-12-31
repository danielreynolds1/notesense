using Xunit;

namespace NoteSense.Domain.Tests;

public class MutationTests
{
    [Fact]
    public void FingerprintsPreserveContentAndIgnorePropertyOrder()
    {
        static string Compute(string json) => Mutation.FingerprintOf(Parse(json));
        var first = Compute("""{"kind":"edit","order":[1,2]}""");
        Assert.Equal(first, Compute("""{"order":[1.0,2],"kind":"edit"}"""));
        Assert.NotEqual(first, Compute("""{"kind":"edit","order":[2,1]}"""));
    }
}
