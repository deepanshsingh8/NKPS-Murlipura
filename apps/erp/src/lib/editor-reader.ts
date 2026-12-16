import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@nkps/shared/lib/supabase/admin";
import type { FeatureKey } from "@nkps/shared/lib/permissions";

/**
 * The client a GET route should READ exam data with.
 *
 * Editors (role 'staff') have no RLS policy on several exam tables, so on
 * their own client a full class comes back as an empty list, and an empty
 * grid that can be saved wipes what was there. Once their grant is confirmed
 * they read on the service role. Everyone else keeps their own client, where
 * RLS scopes teachers to their classes and families to their children.
 */
export async function editorReader(
  supabase: SupabaseClient,
  userId: string,
  featureKey: FeatureKey
): Promise<SupabaseClient> {
  const admin = createAdminClient();
  const [{ data: profile }, { data: perm }] = await Promise.all([
    admin.from("profiles").select("role").eq("id", userId).maybeSingle(),
    admin
      .from("editor_permissions")
      .select("feature_key")
      .eq("editor_id", userId)
      .eq("feature_key", featureKey)
      .maybeSingle(),
  ]);
  return profile?.role === "staff" && perm ? admin : supabase;
}
