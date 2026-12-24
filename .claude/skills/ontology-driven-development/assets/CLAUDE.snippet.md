<!-- Paste into the project's CLAUDE.md (or AGENTS.md). Replace every <...> and fill in the settings.
     <path-to-skill> is where this skill lives, for example .claude/skills/ontology-driven-development
     or skills/ontology-driven-development. It must be a tracked path if the team shares the file. -->

## Ontology-driven development

This project uses ontology-driven development. Before any change in behavior, follow the workflow in the `ontology-driven-development` skill: **change the requirements and the ontology before the code**. If the code and the ontology disagree, the ontology is right. Implement from the ontology, never directly from requirements or prompts, and leave the evidence the skill describes.

@<path-to-skill>/SKILL.md

| Setting | Value |
| --- | --- |
| Ontology file | `ontology/<project>.oont.yaml` |
| Requirements list | `ontology/requirements.md` |
| Check command | `oont validate --strict ontology` |
| Trace command | `oont trace --strict ontology` |
| Coverage command | `oont coverage --strict ontology` |
| Commits command | `oont commits origin/main..HEAD --ontology ontology/<project>.oont.yaml --code src` |
| Test command | `npm test` |
| Extra `x-` fields | none |

@ontology/<project>.oont.yaml
