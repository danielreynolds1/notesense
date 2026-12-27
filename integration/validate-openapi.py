# /// script
# dependencies = ["openapi-spec-validator==0.7.2", "pyyaml==6.0.3", "jsonschema==4.26.0"]
# ///
"""Validate the management API document and exercise its inline examples."""
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator, FormatChecker
from openapi_spec_validator import validate

document = yaml.safe_load((Path(__file__).parents[1] / "backend/management.openapi.yaml").read_text())
validate(document)


def examples(node):
    if isinstance(node, list):
        for child in node:
            yield from examples(child)
    if not isinstance(node, dict):
        return
    schema = node.get("schema", node)
    if "example" in node:
        yield schema, node["example"]
    for entry in node.get("examples", {}).values():
        yield schema, entry["value"]
    for child in node.values():
        yield from examples(child)


count = 0
for rule, value in examples(document):
    # Give component references in nested examples the same resource root.
    schema = {"components": document["components"], **rule}
    Draft202012Validator(schema, format_checker=FormatChecker()).validate(value)
    count += 1
assert count >= 20
print(f"OpenAPI and {count} examples valid")
