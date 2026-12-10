CREATE TABLE IF NOT EXISTS public.order_categories (
  category text PRIMARY KEY,
  team text NOT NULL
);
INSERT INTO public.order_categories (category, team) VALUES
  ('Software', 'Product'), ('Services', 'Delivery')
ON CONFLICT (category) DO NOTHING;
GRANT SELECT ON public.order_categories TO datamoon_reader;
