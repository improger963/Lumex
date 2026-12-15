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
}
