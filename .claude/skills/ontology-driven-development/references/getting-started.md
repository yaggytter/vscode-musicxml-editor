# Starting ODD in a project

Follow these steps when a project has no ontology yet. Copy the templates in [`../assets/`](../assets/) instead of writing the files from scratch.

## 1. Set up the files

1. Create `ontology/` at the repository root. Keep it out of anything that ships to users (packaged documents, release bundles) and out of directories that tests scan.
2. Copy [`requirements.template.md`](../assets/requirements.template.md) to `ontology/requirements.md`.
3. Copy [`starter.oont.yaml`](../assets/starter.oont.yaml) to `ontology/<project>.oont.yaml`, and replace the example with the project's own content.
4. Add the lines in [`CLAUDE.snippet.md`](../assets/CLAUDE.snippet.md) to the project's CLAUDE.md (or AGENTS.md), and fill in the project settings.

## 2. Make the check command available

The check command validates the ontology. Use the `oont` CLI:

```sh
oont validate --strict ontology
```

Install the CLI from npm (Node.js 22 or later), globally or as a development dependency of the project:

```sh
npm install -D @yaggytter/object-ontology-cli   # then: npx oont validate --strict ontology
```

Record the exact command in the project settings. The VS Code extension "Ontology-Driven Development" shows the same diagnostics in the Problems panel while you type. The [CLI reference](https://github.com/yaggytter/vscode-ontology-driven-development/blob/main/docs/en/reference/cli.md) has a GitHub Actions job.

Add the checks to CI, so that an unreferenced requirement, a broken reference or a path to code or tests that does not exist fails the build:

```yaml
- run: oont validate --strict ontology
- run: oont trace --strict ontology --code src      # each action type is named by Ontology: comments in its code and tests
- run: oont coverage --strict ontology --code src   # each validation has a test named with its requirement and action
# on pull requests, with actions/checkout fetch-depth: 0:
- run: oont commits "$BASE_SHA..$HEAD_SHA" --ontology ontology/<project>.oont.yaml --code src
```

Record `oont trace --strict ontology --code <code directories>` as the trace command in the project settings. It passes only once every action type is named by `// Ontology:` comments in its code and in its tests (see Evidence in SKILL.md). An ontology commit that comes before its code fails it, so run it at the end of the work (workflow step 4) and in CI on the latest commit of the pull request, not after each ontology edit.

`oont commits` checks the `Ontology:` and `Requirements:` trailers of each commit in the pull request (see Evidence in SKILL.md). In an existing project, pass `--since <commit>` with the first commit that carries trailers, so that older history is not checked.
## 3. Write the first requirements

**New project:** number the requirements the user gives you (`REQ-001`, …). Ask about anything that is vague, instead of filling the gaps yourself.

**Existing project:** derive the requirements from what the project already promises. Do not invent new behavior.

- user documentation, README feature lists, command and settings tables;
- privacy, security and contribution policies (these often become `NFR-` requirements);
- tests whose names describe behavior.

Give each requirement a `source` that points to where its body lives. Group the IDs by area with gaps (`REQ-001…`, `REQ-010…`, `REQ-020…`), so that later additions fit.

Aim for 15–30 requirements. A first ontology that covers the main operations is enough; ODD grows the ontology with each change.

## 4. Write the first ontology

Work through the requirements in this order:

| In the requirements | In the ontology |
| --- | --- |
| Things the domain deals with (nouns) | `objectTypes` |
| Their attributes | `properties` |
| Relations between things | `linkTypes`, with cardinality |
| Operations, use cases (verbs) | `actionTypes`, `parameters`, `rules` |
| Business rules, constraints | `validations` |
| Notifications and other effects outside the data | `sideEffects` |
| Concrete examples | `objects` |

In an existing project, confirm each validation in the code before writing it. For each action type, add `// Ontology: actionTypes.<apiName>` comments to the entry points and test files that exist today, and check them with `oont trace`. Put anything you could not confirm in the open questions.

Then run the check command until it reports 0 errors and 0 warnings. Export the summary (`oont export summary <file>`) and read it as the agent will; descriptions that read badly there should be rewritten.

## 5. Review with the user

Walk the user through the object types, the action types and the open questions. The diagram in the VS Code extension helps when people from the business side join the review. After the review, follow the workflow in SKILL.md for every change.

## Installing this skill

Use one of these, depending on the agent:

- **Claude Code, one project:** copy this directory to `.claude/skills/ontology-driven-development/` in the project.
- **Claude Code, all projects:** copy it to `~/.claude/skills/ontology-driven-development/`.
- **When `.claude/` is gitignored:** keep the skill in a tracked directory, such as `skills/ontology-driven-development/`, and load it from CLAUDE.md with `@skills/ontology-driven-development/SKILL.md`.
- **Any agent that reads a context file:** keep the directory in the repository and point the context file at `SKILL.md`. In CLAUDE.md, `@path/to/SKILL.md` loads it into every session.

A skill is loaded only when the agent decides it is relevant. To be sure the workflow is followed on every behavior change, also load `SKILL.md` from CLAUDE.md, as the snippet does.
