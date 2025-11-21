-- Migration: Add blockchain tracking columns
-- Description: Track blockchain transaction status and sync state for approvals and requests
-- Date: 2025-11-17

-- Add blockchain tracking to approvals table
ALTER TABLE approvals
  ADD COLUMN IF NOT EXISTS blockchain_tx_hash VARCHAR(66),
  ADD COLUMN IF NOT EXISTS blockchain_confirmed_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS blockchain_synced BOOLEAN DEFAULT false;

-- Add blockchain status tracking to leave_requests table
ALTER TABLE leave_requests
  ADD COLUMN IF NOT EXISTS blockchain_tx_hash VARCHAR(66),
  ADD COLUMN IF NOT EXISTS blockchain_status VARCHAR(50);

-- Add blockchain status tracking to overtime_requests table
ALTER TABLE overtime_requests
  ADD COLUMN IF NOT EXISTS blockchain_tx_hash VARCHAR(66),
  ADD COLUMN IF NOT EXISTS blockchain_status VARCHAR(50);

-- Create indexes for efficient blockchain queries
CREATE INDEX IF NOT EXISTS idx_approvals_blockchain_tx ON approvals(blockchain_tx_hash);
CREATE INDEX IF NOT EXISTS idx_approvals_blockchain_synced ON approvals(blockchain_synced) WHERE blockchain_synced = false;
CREATE INDEX IF NOT EXISTS idx_leave_requests_blockchain_tx ON leave_requests(blockchain_tx_hash);
CREATE INDEX IF NOT EXISTS idx_leave_requests_blockchain_status ON leave_requests(blockchain_status);
CREATE INDEX IF NOT EXISTS idx_overtime_requests_blockchain_tx ON overtime_requests(blockchain_tx_hash);

-- Add comments for documentation
COMMENT ON COLUMN approvals.blockchain_tx_hash IS 'Transaction hash of the approval submission on blockchain';
COMMENT ON COLUMN approvals.blockchain_confirmed_at IS 'Timestamp when blockchain transaction was confirmed';
COMMENT ON COLUMN approvals.blockchain_synced IS 'Whether this approval has been synced with blockchain state';
COMMENT ON COLUMN leave_requests.blockchain_tx_hash IS 'Transaction hash of the request creation on blockchain';
COMMENT ON COLUMN leave_requests.blockchain_status IS 'Current status on blockchain (CREATED, APPROVED, EXECUTED, etc)';
COMMENT ON COLUMN overtime_requests.blockchain_tx_hash IS 'Transaction hash of the request creation on blockchain';
COMMENT ON COLUMN overtime_requests.blockchain_status IS 'Current status on blockchain (CREATED, APPROVED, EXECUTED, etc)';
