-- Date d'envoi de la liste de départ (teesheet) d'un événement.
-- Renseignée par /api/send-teesheet au premier envoi réussi (cron J-1 ou envoi manuel).
-- Sert à « publier » les flights : après cet envoi, les joueurs ne peuvent plus répondre Oui sur la page Participants.
-- À EXÉCUTER AVANT de déployer le code correspondant.
alter table public.events add column if not exists teesheet_sent_at timestamptz;

-- Événements dont la liste de départ a déjà été envoyée AVANT cette mise à jour (à adapter si besoin) :
-- update public.events set teesheet_sent_at = now() where id = '<id de l''événement>';
