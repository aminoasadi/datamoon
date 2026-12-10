CREATE ROLE datamoon_reader LOGIN PASSWORD 'datamoon_demo';
CREATE TABLE public.orders (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ordered_at date NOT NULL,
  category text NOT NULL,
  amount numeric(10,2) NOT NULL
);
INSERT INTO public.orders (ordered_at, category, amount) VALUES
  ('2026-01-08', 'Software', 1200), ('2026-01-22', 'Services', 850),
  ('2026-02-11', 'Software', 1850), ('2026-02-26', 'Services', 1100),
  ('2026-03-10', 'Software', 2350), ('2026-03-27', 'Services', 1450),
  ('2026-04-04', 'Software', 1960), ('2026-04-24', 'Services', 1620),
  ('2026-05-06', 'Software', 2890), ('2026-05-20', 'Services', 1920),
  ('2026-06-05', 'Software', 3250), ('2026-06-25', 'Services', 2160);
GRANT USAGE ON SCHEMA public TO datamoon_reader;
GRANT SELECT ON public.orders TO datamoon_reader;
