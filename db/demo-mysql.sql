USE demo;
CREATE USER 'datamoon_reader'@'%' IDENTIFIED BY 'datamoon_demo';
CREATE TABLE orders (
  id INT PRIMARY KEY AUTO_INCREMENT,
  ordered_at DATE NOT NULL,
  category VARCHAR(100) NOT NULL,
  amount DECIMAL(10,2) NOT NULL
);
INSERT INTO orders (ordered_at, category, amount) VALUES
  ('2026-03-10', 'Software', 2350), ('2026-03-27', 'Services', 1450),
  ('2026-04-04', 'Software', 1960), ('2026-04-24', 'Services', 1620);
GRANT SELECT ON demo.orders TO 'datamoon_reader'@'%';
