-- 闪卡的全息特效：成为闪卡时随机一种，存在实例上。已有的闪卡各补一种
ALTER TABLE user_cards ADD COLUMN IF NOT EXISTS foil_effect text;

UPDATE user_cards
SET foil_effect = (ARRAY[
  'regular', 'reverse', 'cosmos', 'rainbow', 'rainbow-alt', 'radiant', 'amazing', 'secret',
  'shiny-rare', 'shiny-v', 'shiny-vmax', 'v-star', 'v-regular', 'v-union', 'v-full-art', 'v-max',
  'trainer-gallery-holo', 'trainer-gallery-secret', 'trainer-gallery-vmax', 'trainer-gallery-v',
  'trainer-full-art', 'pikachu'
])[1 + floor(random() * 22)::int]
WHERE foil AND foil_effect IS NULL;
