# Object Ontology cheat sheet

This is a summary for writing `*.oont.yaml` quickly. The full rules are in the [format reference](https://github.com/yaggytter/vscode-ontology-driven-development/blob/main/docs/en/reference/object-ontology-format.md), and the reference wins where the two differ.

## Files

- Name the file `*.oont.yaml`, `*.oont.yml` or `*.oont.json`. A plain `.yaml` file is not treated as an ontology.
- Start the file with `objectOntology: 1`.
- API names (type, property, link, link end, interface, action and parameter keys) must match `^[A-Za-z][A-Za-z0-9_]*$`.
- Unknown fields are warnings; keys starting with `x-` are allowed and ignored. Keep file paths and other implementation details out: the code names the ontology in `// Ontology: actionTypes.reserveRoom` comments.

## Skeleton

```yaml
objectOntology: 1
name: Meeting Room Booking
description: One line on what the ontology covers.

requirements:                       # registry: ID -> short title
  REQ-001: { title: Members can book a room for a time range, source: requirements.md }
  REQ-002: Bookings of the same room must not overlap   # short form: the string is the title

objectTypes:
  Room:
    displayName: Meeting room
    description: A bookable meeting room.
    requirements: [REQ-001]
    primaryKey: roomId               # required; one of the properties
    titleProperty: name
    properties:
      roomId: string                 # short form
      name: string
      capacity: { type: integer, unit: people }
      status: { type: string, enum: [active, suspended] }
  Booking:
    primaryKey: bookingId
    requirements: [REQ-001, REQ-002]
    properties:
      bookingId: string
      startsAt: timestamp
      endsAt: timestamp

linkTypes:
  bookingRoom:
    from: { objectType: Booking, name: room, cardinality: one }
    to: { objectType: Room, name: bookings, cardinality: many }

actionTypes:
  reserveRoom:
    description: Book a room for a time range. Agents read this.
    requirements: [REQ-001, REQ-002]
    parameters:
      bookingId: { type: string, required: true }
      room: { type: objectRef, objectType: Room, required: true }
      startsAt: { type: timestamp, required: true }
      endsAt: { type: timestamp, required: true }
    rules:
      - op: createObject
        objectType: Booking
        set: { bookingId: $bookingId, startsAt: $startsAt, endsAt: $endsAt }
      - { op: createLink, linkType: bookingRoom, from: bookingId, to: room }
    validations:
      - description: No other booking of the same room may overlap.
        requirements: [REQ-002]
        expr: "none(room.bookings, b => b.startsAt < endsAt && startsAt < b.endsAt)"
    sideEffects:
      - The organizer receives a confirmation.
  releaseNoShow:
    description: Release a booking nobody checked in to.
    requirements: [REQ-002]
    trigger: { kind: schedule, description: Every minute. }   # the system runs it; without trigger, a user does
    parameters:
      booking: { type: objectRef, objectType: Booking, required: true }
    rules:
      - { op: deleteObject, objectType: Booking, object: booking, description: Its link to the room goes with it. }

objects:                             # examples, not real data
  Room:
    - { roomId: R-A, name: Room A, capacity: 4, status: active }
  Booking:
    - { bookingId: B-1, startsAt: "2026-01-05T10:00:00Z", endsAt: "2026-01-05T11:00:00Z", room: R-A }
```

## Fields

| Where | Fields |
| --- | --- |
| Top level | `objectOntology` (required), `name`, `description`, `namespace`, `requirements`, `objectTypes`, `interfaces`, `linkTypes`, `actionTypes`, `objects` |
| Object type | `primaryKey` (required), `titleProperty`, `displayName`, `pluralDisplayName`, `description`, `icon`, `color`, `implements`, `properties`, `requirements` |
| Property | `type` (required): `string`, `integer`, `decimal`, `double`, `boolean`, `date`, `timestamp`, `geopoint`, or a list such as `string[]`. Also `displayName`, `description`, `unit`, `enum` (strings only), `required` |
| Interface | `displayName`, `description`, `extends`, `properties`, `requirements`. Implementing types must have all its properties. |
| Link type | `from`, `to` (required), `displayName`, `description`, `foreignKey` (`Type.property`), `requirements` |
| Link end | `objectType`, `name` (required), `cardinality` (`one` or `many`, default `many`), `displayName` |
| Action type | `displayName`, `description`, `parameters`, `rules`, `validations`, `sideEffects` (strings), `trigger`, `requirements` |
| Trigger | `kind` (required): `event` or `schedule`; `description` (required): when it runs. Omit `trigger` for an action that a user or an agent runs. |
| Parameter | `type` (required): a property type or `objectRef`; `objectType` (for `objectRef`), `required`, `displayName`, `description`, `enum` |
| Rule | `op`: `createObject`, `modifyObject`, `deleteObject`, `createLink`, `deleteLink`. Object ops take `objectType`; `modifyObject` and `deleteObject` take `object` (a parameter); link ops take `linkType`, `from`, `to`; `set` maps properties to values, and `$name` means a parameter. `description` (optional, non-empty) says in one line what `op` and `set` cannot: a condition on this one effect, a computed value, an upsert, a cascade. A condition that rejects the whole action is a validation, not a rule description. |
| Validation | A plain string, or `{ description (required), expr, requirements }`. The tools do not evaluate `expr`. |
| Requirement entry | A string title, or `{ title (required), description, source }`. IDs match `^[A-Za-z][A-Za-z0-9_.-]*$`, up to 64 characters. |

`requirements: [ID, …]` may appear on object types, interfaces, link types, action types and mapping-form validations. It cannot appear on properties, parameters, rules or link ends.

## Requirement diagnostics

| Code | Severity | When |
| --- | --- | --- |
| `requirement-undefined` | error | A referenced ID is missing from the registry. |
| `requirement-unreferenced` | warning | A registry ID is referenced by no element. Use it as the to-do list while modeling. |
| `requirement-registry-missing` | warning | There are references but no registry. |
| `requirement-duplicate-reference` | warning | The same ID appears twice in one list. |
| `requirement-id-invalid` | error | The ID breaks the ID pattern. |
| `requirement-title-missing` | error | A mapping-form entry has no `title`. |

With `--strict`, warnings fail too, so CI catches unreferenced requirements.
