// Esquemas compartidos. Los servicios validan con ellos en el servidor y la web los reutiliza en sus
// formularios, así las reglas no se duplican (research.md §2).
export * from './common/problem.js';
export * from './common/health.js';
export * from './identity/access.js';
export * from './identity/account.js';
export * from './identity/location.js';
export * from './identity/roles.js';
export * from './identity/staff.js';
export * from './identity/internal.js';
export * from './identity/legal.js';
export * from './identity/session.js';
export * from './identity/me.js';
export * from './identity/activity.js';
export * from './identity/customers.js';
export * from './organizations/tax-id.js';
export * from './organizations/company.js';
export * from './organizations/verification.js';
export * from './organizations/documents.js';
export * from './organizations/review.js';
export * from './organizations/establishment.js';
export * from './organizations/team.js';
export * from './organizations/invitation.js';
export * from './catalog/internal.js';
export * from './catalog/inventory.js';
export * from './catalog/profile.js';
export * from './catalog/resource.js';
export * from './catalog/text.js';
