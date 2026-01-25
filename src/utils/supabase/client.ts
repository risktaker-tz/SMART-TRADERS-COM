import { createClient } from '@supabase/supabase-js';

// Get Supabase URL and anon key from environment or use defaults
const SUPABASE_URL = (process.env.SUPABASE_URL || 
    'https://jcvllmbvqiebxvxnzyfh.supabase.co') as string;

const SUPABASE_ANON_KEY = (process.env.SUPABASE_ANON_KEY || 
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpjdmxsbWJ2cWllYnh2eG56eWZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjE5MTUxNzAsImV4cCI6MjA3NzQ5MTE3MH0.zOGQXhVNfYp0ImMeUn8o2Isn0264VDymr50KFMxQ0xE') as string;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.warn('Supabase URL or Anon Key not configured. Some features may not work.');
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export { SUPABASE_URL, SUPABASE_ANON_KEY };
