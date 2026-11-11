-- Aufgabe 37: Tarifbeschreibungen branchenneutral (vorher „Probetraining-Buchung“, „Kunden zurückholen“).
update public.plans set description = 'WhatsApp, Instagram und Messenger – deine Assistentin antwortet rund um die Uhr und bucht direkt im Chat.' where code = 'start';
update public.plans set description = 'Alle Kanäle inkl. Website-Chat, Anbindung an deine Software, Kund·innen zurückholen und Kennzahlen.' where code = 'pro';
