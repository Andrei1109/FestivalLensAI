-- CHALL-03 — Predefined challenge templates (reference data, applied in every environment).
-- Templates are configuration for the generic rule engine, not separate implementations.
-- Rule shapes are validated by src/modules/challenges/domain/rules.ts (schema version 1).

insert into public.challenge_templates (id, display_name, description, supported_rule_types, required_rule_types, default_rules)
values
  ('product_photo', 'Product Photo',
   'The participant uploads a photograph containing a specified brand product.',
   array['required_product', 'required_zone', 'capture_time_window', 'visual_context', 'festival_context'],
   array['required_product'],
   '[{"id":"product","type":"required_product","productName":"Example product","required":true}]'::jsonb),
  ('visit_brand_booth', 'Visit Brand Booth',
   'The participant uploads a photograph taken at the sponsor''s designated booth.',
   array['brand_booth', 'required_zone', 'capture_time_window', 'visual_context'],
   array['required_zone'],
   '[{"id":"booth","type":"brand_booth","description":"Example brand booth","required":true}]'::jsonb),
  ('selfie_with_logo', 'Selfie with Logo',
   'The participant uploads a photograph in which a person and the sponsor logo appear. No identity matching.',
   array['minimum_people', 'required_logo', 'required_zone', 'capture_time_window', 'festival_context'],
   array['minimum_people', 'required_logo'],
   '[{"id":"person","type":"minimum_people","count":1,"required":true},{"id":"logo","type":"required_logo","brandName":"Example brand","required":true}]'::jsonb),
  ('group_stage_photo', 'Group Stage Photo',
   'Participants upload a group photograph taken at a configured stage.',
   array['minimum_people', 'required_zone', 'festival_context', 'capture_time_window', 'visual_context'],
   array['minimum_people', 'required_zone'],
   '[{"id":"group","type":"minimum_people","count":3,"required":true},{"id":"festival","type":"festival_context","required":false}]'::jsonb)
on conflict (id) do update
  set display_name = excluded.display_name,
      description = excluded.description,
      supported_rule_types = excluded.supported_rule_types,
      required_rule_types = excluded.required_rule_types,
      default_rules = excluded.default_rules;
