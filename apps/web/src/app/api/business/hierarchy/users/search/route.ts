import { logger as techDebtLogger } from '@/lib/utils/logger'
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireBusiness } from '@/lib/auth/requireBusiness';
import { normalizeHierarchyUserSearch } from '@/features/business-panel/services/business-hierarchy-users.server';

export async function GET(request: Request) {
    try {
        const auth = await requireBusiness();
        if (auth instanceof NextResponse) return auth;
        if (!auth.organizationId) {
            return NextResponse.json({ error: 'Organización no asignada' }, { status: 403 });
        }

        const { searchParams } = new URL(request.url);
        const query = normalizeHierarchyUserSearch(searchParams.get('query'));

        const supabase = await createClient();

        let dbQuery = supabase
            .from('organization_users')
            .select(`
                id,
                user_id,
                role,
                job_title,
                status,
                users:users!organization_users_user_id_fkey!inner (
                    id,
                    first_name,
                    last_name,
                    email,
                    profile_picture_url,
                    username
                )
            `)
            .eq('organization_id', auth.organizationId)
            .order('id')
            .limit(20);

        if (query) {
            const q = `%${query}%`;
            dbQuery = dbQuery.or(`first_name.ilike.${q},last_name.ilike.${q},email.ilike.${q}`, { referencedTable: 'users' });
        }


        const { data: users, error } = await dbQuery;

        if (error) {
            techDebtLogger.error('[DEBUG] Error fetching users:', error);
            return NextResponse.json({ error: error.message }, { status: 500 });
        }


        // Flatten the structure for easier frontend consumption
        const formattedUsers = users?.map(u => ({
            ...u,
            ...u.users // Merge user basic info at top level for convenience
        })) || [];

        return NextResponse.json({ users: formattedUsers });

    } catch (error) {
        techDebtLogger.error('Error in user search:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
