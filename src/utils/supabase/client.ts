import { createClient } from '@supabase/supabase-js';

// Get Supabase URL and anon key from environment or use defaults
const SUPABASE_URL = (process.env.SUPABASE_URL || 
    'https://syjtwagdbnohhiwufdax.supabase.co') as string;

const SUPABASE_ANON_KEY = (process.env.SUPABASE_ANON_KEY || 
    'sb_publishable_qKkDwTrabziDM_IMvLrOdw_9peepAGP') as string;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.warn('Supabase URL or Anon Key not configured. Some features may not work.');
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export { SUPABASE_URL, SUPABASE_ANON_KEY };
