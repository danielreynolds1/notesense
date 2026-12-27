using NoteSense;

if (args is ["identity"])
{
    Console.WriteLine(Id());
    return 0;
}
Console.Error.WriteLine("Expected a maintenance command.");
return 2;
