---
name: ontology-driven-development
description: Ontology-driven development (ODD) workflow for a codebase whose source of truth is an Object Ontology (*.oont.yaml) plus a requirements list. Implementation must come from the ontology, never directly from requirements or prompts, with evidence left in commits, code, tests and the pull request. Use it before implementing anything or changing behavior (feature, spec change, bug fix that changes behavior), when adding or changing requirements, when writing or reviewing *.oont.yaml files, when the code and the ontology disagree, and when starting ODD in a new or existing project.
license: MIT
metadata:
  homepage: https://github.com/yaggytter/vscode-ontology-driven-development
---

# Ontology-Driven Development

In ontology-driven development (ODD), a small machine-readable ontology is written after the requirements and before the design, and it stays the source of truth until the end. It says two things:

- **what exists** in the domain: object types, their properties, and the links between them;
- **how it may change**: action types, with parameters, rules, rejection conditions (validations) and side effects.

The ontology is an [Object Ontology](https://github.com/yaggytter/vscode-ontology-driven-development/blob/main/docs/en/reference/object-ontology-format.md) file (`*.oont.yaml`). Every element names the requirement IDs it realizes, so each line of the ontology traces back to a requirement and forward to code and tests.

**The one rule: when behavior changes, change the ontology before the code.** If the code and the ontology disagree, the ontology is right. Change the ontology to match the code only after deciding that the ontology was wrong, and say why in the pull request.

## Implement from the ontology, never from the prompt

The ontology is the only input for implementation. Requirements and prompts are inputs for the **ontology**, not for the code.

- **Do not implement directly from a requirement, an issue, or the user's prompt.** First turn the request into ontology changes: object types, links, action types, validations and side effects. Then implement from the ontology as it is written.
- **If the request asks for behavior the ontology does not contain,** stop and change the ontology first (workflow step 2). Do this even when the request is precise enough to code from.
- **If the request contradicts the ontology,** do not pick one yourself. Show the conflict to the user and decide together. Then change the ontology or the request.
- **While implementing, take every name, parameter, rule, rejection condition and side effect from the ontology.** If you need something the ontology does not say, the ontology is incomplete. Go back and add it; do not fill the gap in code.

## Evidence

Leave evidence that each implementation came from the ontology. A reviewer must be able to check it without asking you.

1. **Order in history:** the ontology change is committed before the code that implements it. Use a separate commit, or a separate pull request when the ontology needs review first.
2. **Trace in the code:** the code points to the ontology, never the other way round. The ontology holds no file paths.
   - Each implementation entry point carries a one-line comment that names its element, for example `// Ontology: actionTypes.reserveRoom (REQ-001, REQ-002)`. Use the path form `<section>.<apiName>`, and start the line with the comment marker.
   - Each test file of an action type carries the same kind of comment, for example `// Ontology: actionTypes.reserveRoom`. The trace command treats a comment in a test file (`*.test.*`, `*.spec.*`, `test/`, …) as the action's tests, and any other comment as its implementation.
   - Each validation test has the requirement ID and the element in its name, for example `REQ-002 reserveRoom: rejects an overlapping booking`.
3. **Trace in the commits:** each commit that implements or changes behavior has these trailers:

   ```text
   Ontology: actionTypes.reserveRoom, objectTypes.Booking
   Requirements: REQ-001, REQ-002
   ```

   Name elements as `<section>.<apiName>`, separated by commas. A commit that changes code without changing behavior (refactoring, tests, dependencies) says `Ontology: none`, optionally followed by the reason. The commits command checks these trailers: in a commit that changes code, every named element and requirement must already be in the ontology of the previous commit.

4. **Trace report:** when you finish, put this table in the pull request description (or in your final report when there is no pull request).

   | Element | Requirements | Ontology commit | Implemented in | Tests |
   | --- | --- | --- | --- | --- |
   | `actionTypes.reserveRoom` | REQ-001, REQ-002 | `abc1234` | `src/booking/reserve.ts` | `src/booking/reserve.test.ts` (3 tests) |

   Add the result of the check command and the test command below the table. List any element that was changed but not implemented yet, and say why.

If you cannot leave a piece of evidence (for example, there is no commit yet), say so in the report. Do not leave it out.

## Project settings

Each project states these in its CLAUDE.md (or AGENTS.md). Use the defaults when it doesn't.

| Setting | Default |
| --- | --- |
| Ontology file | `ontology/<project>.oont.yaml` |
| Requirements list (bodies, open questions) | `ontology/requirements.md` |
| Check command | `oont validate --strict ontology` |
| Trace command | `oont trace --strict ontology --code <code directories>` |
| Coverage command | `oont coverage --strict ontology --code <code directories>` |
| Commits command | `oont commits origin/main..HEAD --ontology <ontology file> --code <code directories>` |
| Test command | the project's usual test command |

If the project has no ontology yet, follow [references/getting-started.md](references/getting-started.md) first.

## Workflow

### 1. Find the impact (before reading code)

Read the ontology. Then, at the start of the task, write down short answers to these questions:

- Which requirements (`REQ-…`, `NFR-…`) does this touch? Is it a new requirement or a change to an existing one?
- Which object types, link types, action types and validations does it touch?
- Which code and tests name those elements in `Ontology:` comments? Search for the element (for example `grep -rn "actionTypes.reserveRoom" src`), or read `elements` in the trace command's `--format json` output. Start reading code there.

If the behavior fits no element, the ontology is missing a concept. Add it before implementing.

### 2. Change the requirements and the ontology first

For any change in behavior, do these before touching code:

1. Add or edit the requirement in the requirements list: its body, acceptance conditions and source.
2. Add the same ID with a short title to the ontology's `requirements:` registry.
3. Reference the ID from every element that realizes it: `requirements: [REQ-…]`.
4. Write each rejection condition as a validation, with a plain-language `description` and an `expr`. Give the validation its own `requirements`.
5. If the system runs an action type instead of a user (on a schedule, or when something happens), set its `trigger`.
6. Run the check command until it reports 0 errors and 0 warnings.

Show the ontology diff to the user and agree on the concepts and operations before implementing. Do this even for small changes.

**Do not guess the answers to these questions.** Ask the user. If they cannot answer yet, record the question in the requirements list's "Open questions" section as `Q-…`.

- **Identity:** what makes two things the same (the primary key)? Are two similar words the same thing or different things?
- **Lifecycle:** is it deleted, or does its state change? What are the states?
- **Cardinality:** one-to-one, one-to-many, or many-to-many?
- **Conditions:** who may run the operation, and in which state? What happens when it is rejected?

### 3. Write tests, then implement

- Start from the ontology as committed, not from the request. Write tests from the action type: for each validation, write one test where it holds and one where it rejects. Name tests as described in [Evidence](#evidence).
- Put an `// Ontology: actionTypes.<apiName>` comment in each test file of the action type.
- Implement exactly what the action type defines: parameters, rules, validations and side effects. To add a side effect, add it to `sideEffects` first.
- Mark each implementation entry point with its `// Ontology: …` comment.

### 4. Check that code and ontology agree

Before reporting the work as done, confirm all of these:

- [ ] The check command reports 0 errors and 0 warnings.
- [ ] The trace command reports 0 errors and 0 warnings. It passes only once every action type is named by `Ontology:` comments in its code and its tests, so run it here, not in step 2. CI runs it on the latest commit of the pull request.
- [ ] The coverage command reports 0 warnings: each validation has a test named with its requirement ID and action.
- [ ] The commits command reports 0 errors for the commits of this work.
- [ ] The project's tests pass.
- [ ] The changed behavior matches the action types, validations and side effects as written.
- [ ] Answered open questions are removed, and new ones are recorded.
- [ ] Every piece of evidence is in place: commit order, `// Ontology:` comments in the code and the tests, test names, commit trailers.
- [ ] The trace report is written.
- [ ] A separate agent (a fresh session or subagent, not the author) has reviewed the change against the ontology, following [references/ai-review.md](references/ai-review.md), and every blocking finding is resolved.

### When the ontology does not need to change

Work that does not change behavior needs no ontology change: refactoring, adding tests, updating dependencies, fixing typos. Moving or renaming files does not touch the ontology: the `Ontology:` comments move with the code. If you find the code and the ontology disagree, tell the user instead of quietly fixing either one.

## Writing the ontology

- **Model what users act on, not the implementation.** Object types are things in the domain (a booking, a document, a shipment), not tables, classes or screens. Avoid meta concepts that make the model talk about itself.
- **Every write is an action type.** If something can change data, it is an action type with parameters and rules. Anything else is read-only.
- **Validations are rejection conditions only.** A property that always holds ("positions are stored outside the file") goes into the action's `description` or `sideEffects`.
- **Only write behavior you have confirmed.** Confirm it in the code, the documents, or with the user. Put anything unconfirmed in the open questions, not in a validation.
- **Names:** API names in English, `PascalCase` for object types and interfaces, and `camelCase` for everything else. Display names and descriptions may be in the team's language. Keep descriptions on one line; a folded `>-` block adds stray spaces in some languages.
- **Requirement IDs:** `REQ-` for functional requirements and `NFR-` for cross-cutting quality requirements. Leave gaps between areas (`REQ-010`, `REQ-020`, …). Never reuse a retired ID for a different meaning.
- **Registry titles are short.** Bodies and acceptance conditions belong in the requirements list.
- **Example objects** (`objects:`) should come from real cases: real records, real messages, real samples.
- **Who runs an action:** without `trigger`, a user or an agent runs it. If the system runs it, write `trigger: { kind: schedule, description: Every minute. }` (or `kind: event` for "when something happens").
- **Keep implementation details out.** File paths, UI commands, CLI forms and storage locations are not domain knowledge. The code names the ontology in `Ontology:` comments; the ontology does not name the code. Before you drop such a note, move any behavior it states into a `description`: a storage note often hides a rule, such as how records written before a change are read. Put the rest in the project's design documents.
- **Say in a rule's `description` what `op` and `set` cannot:** a condition (only when every required part is filled), a computed value (one more than the current version), an upsert, a cascade, or one object per item. A condition in a rule's `description` makes only that effect conditional, and the action still succeeds. If the condition rejects the whole action, write it as a validation instead, so it has requirement IDs and a test.
- **`x-` fields** are notes that the tools ignore. Use them sparingly, for something you are trying out. When one proves useful, propose it as a regular field; when nobody reads it any more, delete it. If the project uses `x-` fields, list them in its CLAUDE.md.

The format in short is in [references/object-ontology-cheatsheet.md](references/object-ontology-cheatsheet.md).

## Commits and pull requests

- Put the ontology change and the code change in the same pull request, with the ontology commit first.
- Add the `Ontology:` and `Requirements:` trailers to every commit that implements or changes behavior.
- Put the trace report in the pull request description.
- Add a new requirement and the elements that reference it in the same pull request. `--strict` fails on unreferenced requirements.

## Tools

- **`oont` CLI:** `oont validate <path>... [--strict] [--format json]` checks files and directories. `oont trace <path>... --code <path>... [--strict] [--format json]` checks that every action type is named by `Ontology:` comments in its code and its tests, and that every element a comment names exists; the json output lists each element's files. `oont coverage <path>... --code <path>... [--strict]` checks that each validation's requirement is named with its action in the action's test files. `oont commits <range> --ontology <file> --code <path>...` checks the commit trailers. `oont review-context <base>..<head> --ontology <file> [--code <path>...]` writes the material for the AI review. `oont export summary|tools|turtle <file>` writes an LLM context summary, agent tool definitions, or Turtle.
- **VS Code extension "Ontology-Driven Development":** shows diagnostics while typing, a diagram for review with the business, an Inspector and an Actions panel showing each element's requirements, and local SPARQL. Example: a SPARQL query listing which actions modify a given type gives you the impact of a change.
