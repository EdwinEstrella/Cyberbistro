// lookup-business-rnc: proxies DGII business RNC lookups to MegaPlus.
import { handleRequest } from "./handler.ts";

Deno.serve((req) => handleRequest(req, { fetch }));
