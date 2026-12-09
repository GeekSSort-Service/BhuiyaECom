-- Each e-mail's optional heading and button. The design shared by all e-mails is a settings row (messages.design).
ALTER TABLE message_templates
    ADD COLUMN heading text NOT NULL DEFAULT ''
        CONSTRAINT message_templates_heading_short CHECK (char_length(heading) <= 200),
    ADD COLUMN button text NOT NULL DEFAULT 'none'
        CONSTRAINT message_templates_button_known CHECK (button IN ('none', 'facebook', 'whatsapp', 'call', 'link')),
    ADD COLUMN button_label text NOT NULL DEFAULT ''
        CONSTRAINT message_templates_button_label_short CHECK (char_length(button_label) <= 60),
    ADD COLUMN button_url text NOT NULL DEFAULT ''
        CONSTRAINT message_templates_button_url_short CHECK (char_length(button_url) <= 300);
