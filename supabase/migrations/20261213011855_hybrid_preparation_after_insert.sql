-- SOFIA Learning. Requiere 20261211120000_hybrid_preparation_receipt.
-- El UPSERT de live_studio_commit solo debe validar la plantilla si inserta una fila.
-- AFTER sigue dentro de la transacción y un rechazo revierte la creación completa.
-- Reejecutable sin tocar datos ni permisos. Para revertir, reemplazar AFTER por BEFORE.
create or replace trigger confirm_initial_hybrid_preparation
  after insert on public.live_studio_state
  for each row execute function public.confirm_initial_hybrid_preparation();
