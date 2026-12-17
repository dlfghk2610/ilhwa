import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createTempAccountsHandler } from "./handler.ts";

Deno.serve(createTempAccountsHandler(createClient, corsHeaders, (name) => Deno.env.get(name)));
