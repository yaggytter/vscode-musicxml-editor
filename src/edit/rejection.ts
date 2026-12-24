/** An edit that the ontology does not allow here. The message is shown to the user. */
// Ontology: actionTypes.changePitch (REQ-026)
export class EditRejection extends Error {}

export function reject(message: string): never {
  throw new EditRejection(message);
}
