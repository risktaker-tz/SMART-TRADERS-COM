import { supabase } from './client';

export const EMAIL_KEY = 'client.email';

export const getCachedEmail = (): string => localStorage.getItem(EMAIL_KEY) ?? '';
export const setCachedEmail = (email: string): void => localStorage.setItem(EMAIL_KEY, email);
export const clearCachedEmail = (): void => localStorage.removeItem(EMAIL_KEY);

export async function upsertUserActivity(email: string, isActive: boolean): Promise<void> {
	if (!email) return;
	const { error } = await supabase.rpc('fn_upsert_user_activity', { p_email: email, p_is_active: isActive });
	if (error) {
		// eslint-disable-next-line no-console
		console.error('Supabase upsertUserActivity error:', error);
	}
}
