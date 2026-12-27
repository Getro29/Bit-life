-- Banco D1 "bitlife-limites" (binding DB do Worker preco-carta): quantos resumos de vídeo cada um já fez no dia.
-- quem = 'total' ou o hash do IP. Os dias passados são apagados pelo próprio Worker.
CREATE TABLE IF NOT EXISTS uso (
  dia TEXT NOT NULL,
  quem TEXT NOT NULL,
  n INTEGER NOT NULL CHECK (n > 0),
  PRIMARY KEY (dia, quem)
);
