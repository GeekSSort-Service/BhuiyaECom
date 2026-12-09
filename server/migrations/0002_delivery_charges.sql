-- PLACEHOLDER delivery charges (60 inside Dhaka, 120 outside, no free delivery): nobody has chosen the real ones yet.
-- The owner changes them with POST /admin/delivery.
INSERT INTO settings (key, value) VALUES
    ('delivery.inside_fee_paisa', to_jsonb(6000)),
    ('delivery.outside_fee_paisa', to_jsonb(12000)),
    ('delivery.free_over_paisa', to_jsonb(0))
ON CONFLICT (key) DO NOTHING;
