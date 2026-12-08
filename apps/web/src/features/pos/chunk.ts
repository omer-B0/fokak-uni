// THE POS'S CHUNK ENTRY (2026-09-28): the booth till, loaded lazily from router.tsx exactly like the admin panel
// (features/admin/chunk.ts), so a storefront visitor never downloads it.
export { default as PosLoginPage } from './PosLoginPage';
export { default as PosIndexRedirect } from './PosIndexRedirect';
export { default as PosSessionPage } from './PosSessionPage';
export { default as PosSalePage } from './PosSalePage';
export { default as PosCloseSessionPage } from './PosCloseSessionPage';
export { default as PosRefusedSalesPage } from './PosRefusedSalesPage';
export { default as PosLayout } from './PosLayout';
export { default as PosGate } from './PosGate';
export { StaffAuthProvider } from '../../stores/staffAuth';
export { PosSessionProvider } from '../../stores/posSession';
