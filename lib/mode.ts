// Read-only mode, for publishing the results online: SIFFROR_READONLY=1 makes every route that
// runs a model or writes to the database refuse, and the pages hide the controls for them.
// Read at request time, so one build can be served either way.

export const isReadOnly = () => process.env.SIFFROR_READONLY === "1";

export const READ_ONLY_MESSAGE = "Den här versionen är skrivskyddad. Kontroller och bedömningar görs i den lokala versionen.";
