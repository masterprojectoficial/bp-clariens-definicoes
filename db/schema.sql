-- BP & Clariens | Definições de negócio — banco bp_clariens (MySQL 8, RDS da Master Project)
CREATE DATABASE IF NOT EXISTS bp_clariens CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE bp_clariens;

-- Estado atual (áreas, descritivos, ações, documentos, lixeira) em JSON, com revisão para evitar sobrescrita.
CREATE TABLE IF NOT EXISTS bp_state (
  id VARCHAR(16) PRIMARY KEY, json MEDIUMTEXT NOT NULL, rev VARCHAR(64) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), updated_by VARCHAR(200) NOT NULL DEFAULT '');

-- Histórico de alterações, em blocos por sessão de edição.
CREATE TABLE IF NOT EXISTS bp_audit (
  id VARCHAR(100) PRIMARY KEY, events MEDIUMTEXT NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), updated_by VARCHAR(200) NOT NULL DEFAULT '');

-- Quem pode entrar. pass_hash NULL = ainda não criou a senha (primeiro acesso).
CREATE TABLE IF NOT EXISTS bp_users (
  email VARCHAR(255) PRIMARY KEY, name VARCHAR(200) NOT NULL DEFAULT '', pass_hash VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), last_login DATETIME(3) NULL);

-- Anexos (até 4 MB cada).
CREATE TABLE IF NOT EXISTS bp_files (
  id VARCHAR(100) PRIMARY KEY, name VARCHAR(500) NOT NULL DEFAULT '', type VARCHAR(200) NOT NULL DEFAULT 'application/octet-stream',
  size INT NOT NULL DEFAULT 0, data LONGBLOB NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), created_by VARCHAR(255) NOT NULL DEFAULT '');

-- Liberar uma pessoa (ela cria a senha no primeiro acesso):
-- INSERT INTO bp_users (email, name) VALUES ('pessoa@empresa.com.br', 'Nome da Pessoa');
-- Resetar a senha de alguém (volta para "Criar senha"):
-- UPDATE bp_users SET pass_hash = NULL WHERE email = 'pessoa@empresa.com.br';
-- Remover acesso:
-- DELETE FROM bp_users WHERE email = 'pessoa@empresa.com.br';
