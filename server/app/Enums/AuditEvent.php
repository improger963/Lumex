<?php

namespace App\Enums;

/**
 * Canonical audit events recorded by App\Listeners\RecordAuditEvent.
 *
 * The frontend never sends these tokens — Actions dispatch a domain event
 * which the listener converts into a row. The `domain` grouping is used by
 * `GET /api/v1/admin/audit-logs` filters.
 */
enum AuditEvent: string
{
    // Authentication
    case LoginSuccess = 'auth.login.success';
    case LoginFailed = 'auth.login.failed';
    case Logout = 'auth.logout';
    case LogoutAll = 'auth.logout.all';
    case SessionRevoked = 'auth.session.revoked';

    // Registration & profile
    case CustomerRegistered = 'identity.register.customer';
    case StaffCreated = 'identity.staff.created';
    case ProfileUpdated = 'identity.profile.updated';
    case PasswordChanged = 'identity.password.changed';

    // Recovery
    case PasswordResetRequested = 'recovery.password.requested';
    case PasswordResetCompleted = 'recovery.password.completed';
    case EmailVerificationRequested = 'recovery.email.requested';
    case EmailVerified = 'recovery.email.verified';

    // RBAC
    case RoleAssigned = 'rbac.role.assigned';
    case RoleRevoked = 'rbac.role.revoked';
    case RoleCreated = 'rbac.role.created';
    case RoleUpdated = 'rbac.role.updated';
    case PermissionChanged = 'rbac.permission.changed';

    // Account lifecycle
    case AccountSuspended = 'account.suspended';
    case AccountReactivated = 'account.reactivated';
    case AccountArchived = 'account.archived';

    // Catalog (Backend V3)
    case ProductCreated = 'catalog.product.created';
    case ProductUpdated = 'catalog.product.updated';
    case ProductPublished = 'catalog.product.published';
    case ProductArchived = 'catalog.product.archived';
    case CategoryCreated = 'catalog.category.created';
    case CategoryUpdated = 'catalog.category.updated';
    case CategoryDeleted = 'catalog.category.deleted';
    case BrandCreated = 'catalog.brand.created';
    case BrandUpdated = 'catalog.brand.updated';
    case AttributeUpdated = 'catalog.attribute.updated';
    case ProductImported = 'catalog.product.imported';
    case ProductExported = 'catalog.product.exported';
}
