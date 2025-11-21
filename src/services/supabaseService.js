const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = createClient(supabaseUrl, supabaseKey);

async function getOrCreateConversation(phone, waProfileName) {
  const { data, error } = await supabase
    .from('conversations')
    .select('*')
    .eq('phone', phone)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;

  if (data) return data;

  const { data: inserted, error: insErr } = await supabase
    .from('conversations')
    .insert({
      phone,
      wa_profile_name: waProfileName,
      state: 'ask_name'
    })
    .select()
    .single();

  if (insErr) throw insErr;
  return inserted;
}

async function updateConversation(id, patch) {
  patch.updated_at = new Date().toISOString();
  const { data, error } = await supabase
    .from('conversations')
    .update(patch)
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  return data;
}

async function createAppointment({ conversation_id, patient_full_name, phone, scheduled_for, calendar_event_id }) {
  const { data, error } = await supabase
    .from('appointments')
    .insert({
      conversation_id,
      patient_full_name,
      phone,
      scheduled_for,
      calendar_event_id
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

async function getPendingFollowups(nowIso) {
  const { data, error } = await supabase
    .from('conversations')
    .select('*')
    .lte('followup_due_at', nowIso)
    .eq('followup_done', false);

  if (error) throw error;
  return data;
}

module.exports = {
  supabase,
  getOrCreateConversation,
  updateConversation,
  createAppointment,
  getPendingFollowups
};
