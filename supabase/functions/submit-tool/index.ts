// submit-tool: the public submit endpoint for the AI tools directory. All logic is in handler.ts (shared with the
// MCP server, supabase/functions/mcp). Deploy: supabase functions deploy submit-tool --no-verify-jwt
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { handleSubmit } from "./handler.ts";

serve((req) => handleSubmit(req));
