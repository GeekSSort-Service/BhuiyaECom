# Test coverage map

Each idea from the two checklists in `~/Desktop/EComTest` (Auth & Payment Testing Checklist, eCommerce Testing Template) set against what this shop is and what is tested today. Written 2026-12-09. The automated tests are the HTTP tests in `e2e/api/` (`pnpm test:api`), the browser tests in `e2e/` (`pnpm test:e2e`) and the k6 smoke run (`pnpm test:load`).

**How to read the status**

| Status | Meaning |
|---|---|
| Covered | an automated test checks it; the file is named |
| Partly covered | some of it is tested; the note says which part |
| Testable now | the shop can do it and a test could be written, but none exists yet |
| Needs storefront | waits for pages that do not exist yet (the storefront is a placeholder) |
| Planned (M7) | in the plan (customer accounts with a phone code, saved addresses, order history, wishlist) but not built; not needed for a guest, cash-on-delivery launch |
| Gap | the shop does not do this today; the owner decides whether it should |
| Not checked | I did not verify it; this is not a claim that it works |
| Not planned | the feature does not exist in this shop (cash on delivery only, no passwords for customers, no MFA, no social login) |

The "Phase" and "Actual Result" columns in the spreadsheets are template text, not results from this shop, and were not used.

**Totals**

| Sheet | Total | Covered | Partly covered | Testable now | Needs storefront | Planned (M7) | Gap | Not checked | Not planned |
|---|---|---|---|---|---|---|---|---|---|
| Authentication | 79 | 21 | 2 | 5 | 0 | 0 | 4 | 1 | 46 |
| Authorization | 41 | 26 | 1 | 3 | 0 | 0 | 1 | 0 | 10 |
| Payment | 90 | 10 | 7 | 3 | 10 | 0 | 3 | 5 | 52 |
| eCommerce | 70 | 27 | 9 | 1 | 5 | 10 | 5 | 4 | 9 |
| **All** | **280** | **84** | **19** | **12** | **15** | **10** | **13** | **10** | **117** |

## Gaps found while mapping (for the owner to decide)

1. **Sign-ins are not in the history.** Successful and failed sign-ins and sign-outs leave no record; staff, product, stock, discount and cancelled-order changes do. (Authentication 41)
2. **Refused calls are not in the history.** A cashier trying an owner route gets a 403 that is not written down. (Authorization 26)
3. **A sign-in lasts a fixed 10 hours, with no idle timeout.** A forgotten open screen stays open. (Authentication 9, eCommerce 59)
4. **No "change my password".** Only another owner can set a new one, and an owner cannot set their own. (Authentication 23)
5. **No sign-in notification** by e-mail or SMS. (Authentication 26)
6. **No order confirmation or "back in stock" message** until SMS is connected. (eCommerce 21, Payment 11 and 15)
7. **The store API cannot filter by price or rating, and sorts by date only.** (eCommerce 24 to 26)
8. **No alerts for admins** on problems. (Payment 84)
9. **The admin keeps its sign-in token in `sessionStorage`**, which page scripts can read. It is gone when the tab closes. Confirm this is acceptable. (Authentication 62)

## What the new tests found out

None of the tests found a bug in the server. They did settle how it behaves: a login that is switched off answers exactly like a wrong password; a new password ends the old sessions; a role change takes effect on the next request without a new sign-in; and a promotion code that is switched off after it was put on a bag is dropped when the order is placed, with the customer told first.

## The full list

### Authentication

| # | Test case | What it asks | Status | Where or why |
|---|---|---|---|---|
| 1 | Login with Valid Credentials | Ensure users can log in using correct email/username and password. E.g., user@example.com … | Covered | e2e/api/auth.spec.ts, setup.ts |
| 2 | Login with Invalid Credentials | Verify login fails with incorrect credentials. E.g., correct username but wrong password. | Covered | e2e/api/auth.spec.ts, e2e/api/accounts.spec.ts |
| 3 | Password Field Masking | Check that the password is masked with asterisks or dots while typing. | Testable now | browser: the admin form; add an assertion to e2e/admin-login.spec.ts |
| 4 | Case Sensitivity in Username and Password | Verify whether the system treats case variations of username/password differently. E.g., A… | Covered | e2e/api/accounts.spec.ts: e-mail ignores case and spaces, password does not |
| 5 | Forgot Password Flow | Ensure the "Forgot Password" link works, sending a reset link to the registered email addr… | Not planned | no self-service reset; an owner issues a new password (covered in accounts) |
| 6 | Password Reset Link Expiry | Verify that the password reset link expires after a set time (e.g., 24 hours). | Not planned | no reset links |
| 7 | Password Complexity Requirements | Check if passwords require a mix of uppercase letters, lowercase letters, numbers, and spe… | Not planned | staff cannot choose a password: the server makes it (length checked in accounts) |
| 8 | Account Lockout after Multiple Failed Attempts | Verify the account gets locked after 5 failed login attempts and stays locked for a certai… | Covered | e2e/api/accounts.spec.ts: 8 wrong tries lock the login for 15 minutes, from any address |
| 9 | Session Timeout | Ensure user sessions automatically log out after a period of inactivity (e.g., 30 minutes)… | Gap | a sign-in lasts a fixed 10 hours; there is no idle timeout (expiry checked in accounts). Owner decision |
| 10 | Persistent Sessions ("Remember Me") | Test the "Remember Me" option to ensure the session persists after browser closure but als… | Not planned | no "remember me": the token lives in the tab (sessionStorage) |
| 11 | Error Message Security | Ensure that error messages for failed login attempts don’t reveal whether the username or … | Covered | e2e/api/auth.spec.ts, e2e/api/accounts.spec.ts: wrong password and unknown e-mail answer the same |
| 12 | Login using Social Accounts | Test login using a social account (e.g., Google, Facebook). Verify redirection to the corr… | Not planned | no social login |
| 13 | Already Logged in with Social Account | If a user is already logged in with a social account, ensure that attempting to log in aga… | Not planned | no social login |
| 14 | Register using Social Account if Email Already Exists | If a user tries to register via a social account with an email that is already in use, ens… | Not planned | no social login |
| 15 | Account Registration (Email Confirmation) | Check whether the user receives an email confirmation link and that the account remains in… | Not planned | staff are added by an owner; no e-mail confirmation |
| 16 | Email Confirmation Expiry | Verify that the email confirmation link expires after a set time (e.g., 48 hours) and cann… | Not planned | no confirmation links |
| 17 | Resend Email Confirmation | Ensure users can request a new confirmation email if they didn’t receive or missed the fir… | Not planned | no confirmation links |
| 18 | Multi-Factor Authentication (MFA) Setup | Test the setup process for MFA (e.g., via OTP or Google Authenticator). | Not planned | no MFA |
| 19 | MFA Enforcement | Verify that MFA is required for login if it's enabled for an account. Ensure proper redire… | Not planned | no MFA |
| 20 | MFA Backup Codes | Ensure users receive backup codes when MFA is enabled and that these codes can be used in … | Not planned | no MFA |
| 21 | Password Expiration Policy | Test if the system enforces password expiration (e.g., every 90 days) and prompts users to… | Not planned | no password expiry |
| 22 | Concurrent Sessions Handling | Ensure that if a user logs in from another device, the previous session is logged out or p… | Covered | e2e/api/accounts.spec.ts: several sign-ins at once are allowed; each ends on its own |
| 23 | Change Password | Verify the user can change their password, and check whether the old password is required … | Gap | no "change my password": only another owner can set one (checked in accounts) |
| 24 | Log Out Functionality | Ensure the "Log Out" button works and ends the session immediately. | Covered | e2e/api/auth.spec.ts, e2e/api/accounts.spec.ts |
| 25 | Password History Enforcement | Verify users cannot reuse any of their recent passwords (e.g., the last 3 passwords). | Not planned | staff cannot choose passwords |
| 26 | Login Notification | Check if users receive a notification/email after a successful login, especially when logg… | Gap | no e-mail or SMS on sign-in |
| 27 | Login from Multiple Devices | Test logging in from different devices to ensure consistent behavior and that users are no… | Partly covered | e2e/api/accounts.spec.ts: two sign-ins; no notification exists |
| 28 | Brute Force Attack Prevention | Ensure the system prevents multiple rapid login attempts (e.g., by rate-limiting or CAPTCH… | Covered | e2e/api/accounts.spec.ts (the server) and e2e/api/edge.spec.ts (nginx, opt-in with API_EDGE_LIMITS=on) |
| 29 | CAPTCHA on Login and Registration | Verify that CAPTCHA is triggered after multiple failed login attempts or suspicious regist… | Not planned | no CAPTCHA; the sign-in limit does the job |
| 30 | Cross-Site Request Forgery (CSRF) Prevention | Test if CSRF tokens are implemented on login and logout forms to prevent CSRF attacks. | Covered | e2e/api/accounts.spec.ts: the token is a header, a cookie alone is refused, so a forged form post cannot sign anyone in |
| 31 | Replay Attack Prevention | Ensure that authentication tokens (e.g., session cookies or JWTs) cannot be reused (replay… | Covered | e2e/api/accounts.spec.ts, e2e/api/auth.spec.ts: a signed-out or altered token is refused |
| 32 | Secure Cookie Flags | Verify that cookies related to authentication have HttpOnly, Secure, and SameSite flags to… | Covered | e2e/api/accounts.spec.ts: no cookie is set at all |
| 33 | API Authentication Testing | Test if API endpoints are properly authenticated and require valid tokens (e.g., JWT, OAut… | Covered | e2e/api/auth.spec.ts: every admin operation (150+) refuses no, made-up and wrong-kind tokens |
| 34 | Single Sign-On (SSO) Testing | Test integration with Single Sign-On providers like Azure AD or Okta, ensuring correct red… | Not planned | no SSO |
| 35 | Forgotten MFA Device Recovery | Ensure users can recover their account if they lose access to their MFA device (e.g., via … | Not planned | no MFA |
| 36 | Third-Party OAuth Integration | Test if OAuth logins (e.g., via Google or Facebook) are secure, ensuring proper access tok… | Not planned | no OAuth |
| 37 | OAuth Token Revocation | Ensure users can revoke OAuth tokens, preventing future use of previously granted permissi… | Not planned | no OAuth |
| 38 | Password Manager Compatibility | Ensure compatibility with popular password managers (e.g., LastPass, 1Password) for saving… | Testable now | manual, in a browser |
| 39 | Credential Exposure in URL | Ensure that sensitive credentials (e.g., tokens, passwords) are not exposed in URL query p… | Covered | e2e/api/accounts.spec.ts: the sign-in reads the body only; GET gives 405 |
| 40 | JWT Claims Validation | Verify the content and validity of JSON Web Token (JWT) claims, including expiration, issu… | Not planned | tokens are random strings, not JWTs (accounts checks the shape and 10 hour life) |
| 41 | Authentication Logs and Audits | Check if all login, logout, and failed login attempts are properly logged, including detai… | Gap | staff changes, stock, products, discounts and cancelled orders are in the history; sign-ins, failed sign-ins and sign-outs are not (discounts checks what is recorded) |
| 42 | Two-Factor Authentication (2FA) Bypass Testing | Ensure attackers cannot bypass 2FA by manipulating parameters, using reused tokens, or tak… | Not planned | no MFA |
| 43 | Temporary Block after Failed MFA Attempts | Verify that the system temporarily blocks users after several failed MFA attempts, similar… | Not planned | no MFA |
| 44 | Auto-Logout after MFA Setup Completion | Ensure that users are automatically logged out after enabling MFA and are required to log … | Not planned | no MFA |
| 45 | Passwordless Authentication | Test passwordless login flows, such as via email magic links or phone number OTPs, and ens… | Not planned | no passwordless login |
| 46 | Account Takeover Prevention | Verify that attackers cannot take over accounts by manipulating email, password reset, or … | Covered | e2e/api/accounts.spec.ts: only an owner can reset a password, and it ends the old sessions |
| 47 | Email Change Flow | Test the process for changing the email address associated with an account. Ensure an emai… | Not planned | no e-mail change: a login is created and switched off, not edited |
| 48 | Phone Number Verification via OTP | Test phone number verification by sending a one-time password (OTP) and ensure the flow is… | Not planned | no phone verification at sign-in |
| 49 | Session Fixation Testing | Verify that the session ID is regenerated after login to prevent attackers from using fixe… | Covered | e2e/api/accounts.spec.ts: every sign-in gets a new random token |
| 50 | Social Account Logout Handling | Ensure that when users log out of the application, their session with the linked social ac… | Not planned | no social login |
| 51 | Social Account Relinking after Logout | Test the process of logging out and logging back in with a different social account. Verif… | Not planned | no social login |
| 52 | Multi-User Logins in One Browser | Test logging in as multiple users within the same browser session using different tabs or … | Testable now | browser: two tabs, two logins (the token is per tab) |
| 53 | SAML SSO Integration Testing | Verify proper integration and behavior of Security Assertion Markup Language (SAML)-based … | Not planned | no SAML |
| 54 | Inactive Account Reactivation | Ensure that inactive (deactivated or suspended) accounts cannot log in unless reactivated,… | Covered | e2e/api/accounts.spec.ts: a switched-off login cannot sign in and loses its sessions |
| 55 | Federated Identity Providers Integration | Test integration with federated identity providers like Microsoft or LDAP, ensuring proper… | Not planned | no federated login |
| 56 | OAuth Scopes Limitation | Ensure that OAuth scopes are properly limited to prevent over-permissioning, giving third-… | Not planned | no OAuth |
| 57 | Token Signing Algorithm Tampering | Test if the system can detect and reject JWT tokens with tampered or downgraded signing al… | Not planned | no JWT |
| 58 | Forgotten Social Login Account Handling | Ensure there is a process for users who forget which social account they used to register … | Not planned | no social login |
| 59 | CAPTCHA Bypass Testing | Attempt to bypass CAPTCHA mechanisms using automation tools or scripts and verify CAPTCHA … | Not planned | no CAPTCHA |
| 60 | Third-Party API Authentication | Test the security of third-party APIs using OAuth, API keys, or tokens to ensure proper va… | Not planned | no third-party sign-in |
| 61 | API Rate Limiting for Authentication Endpoints | Ensure rate limiting is applied to API endpoints responsible for login, registration, and … | Covered | e2e/api/accounts.spec.ts, e2e/api/edge.spec.ts |
| 62 | Authorization Token Storage in Local Storage vs. Cookies | Test if tokens (e.g., JWT) are stored securely, ensuring that sensitive tokens are not sto… | Not checked | the admin keeps its token in sessionStorage (per tab, gone when the tab closes, readable by page scripts). Accepted risk to confirm |
| 63 | Email Enumeration Protection | Test if attackers can enumerate valid email addresses by triggering different responses fo… | Covered | e2e/api/accounts.spec.ts, e2e/api/auth.spec.ts: same answer for a real and an unknown e-mail |
| 64 | Account Deletion Testing | Verify the process for account deletion, ensuring that all associated data (e.g., social l… | Partly covered | staff are switched off, never deleted (accounts); shop customers have no accounts |
| 65 | Token Expiry Warning | Test if users receive a warning or are prompted to re-authenticate shortly before session … | Not planned | no expiry warning |
| 66 | OAuth Redirect URL Validation | Ensure that OAuth redirect URLs are validated against a whitelist to prevent attackers fro… | Not planned | no OAuth |
| 67 | Account Sharing Detection | Verify if the system detects and restricts multiple users from sharing the same account by… | Not planned | no sharing detection |
| 68 | Browser Autofill for Login Fields | Test if the browser's autofill feature works correctly with login fields, ensuring it does… | Testable now | manual, in a browser |
| 69 | Idle Session Timeout Warning | Check if users are warned before their session times out due to inactivity, giving them th… | Not planned | no idle warning |
| 70 | Password Exposure in Logs | Ensure that sensitive information such as passwords or tokens is not being logged in serve… | Testable now | grep the server and nginx logs after a sign-in; not automated yet |
| 71 | OAuth State Parameter Validation | Verify that the OAuth state parameter is properly validated to prevent CSRF attacks during… | Not planned | no OAuth |
| 72 | Behavioral Analysis for Suspicious Login Activities | Ensure the system performs behavioral analysis (e.g., time, location, and device checks) t… | Not planned | no behavioural checks |
| 73 | Weak Password Dictionary Check | Test if the system prevents users from setting weak passwords that are commonly used (e.g.… | Not planned | staff cannot choose passwords |
| 74 | Token Replay Attack Detection | Ensure the system can detect and block attempts to reuse (replay) previously valid tokens … | Covered | e2e/api/accounts.spec.ts: a token ended by sign-out is refused |
| 75 | Biometric Authentication | Test biometric authentication (e.g., fingerprint, face ID) for mobile or web applications,… | Not planned | no biometrics |
| 76 | Force Logout from All Devices | Verify that users have the option to force a logout from all devices and check that this a… | Covered | e2e/api/accounts.spec.ts: "sign out everywhere" |
| 77 | OAuth Token Rotation | Ensure that OAuth tokens are rotated after they are used and that refresh tokens work corr… | Not planned | no OAuth |
| 78 | Social Login Permission Revocation | Test the process of revoking social login permissions (e.g., unlinking Facebook), ensuring… | Not planned | no social login |
| 79 | Session Hijacking Prevention | Test if the application is vulnerable to session hijacking by manipulating session tokens … | Covered | e2e/api/accounts.spec.ts: altered, cut, extended, upper-cased or misplaced tokens are refused |

### Authorization

| # | Test case | What it asks | Status | Where or why |
|---|---|---|---|---|
| 1 | Role-Based Access Control (RBAC) - User Role | Ensure regular users cannot access admin pages or privileged actions like deleting other u… | Covered | e2e/api/auth.spec.ts: a cashier is refused every owner route; shop customers have no accounts |
| 2 | Role-Based Access Control (RBAC) - Admin Role | Verify that admin users have access to management features like user suspension, but canno… | Covered | e2e/api/auth.spec.ts, e2e/api/accounts.spec.ts |
| 3 | Role-Based Access Control (RBAC) - General | Test that users with different roles (e.g., admin, user) can only access areas of the appl… | Covered | e2e/api/auth.spec.ts, e2e/api/accounts.spec.ts: owner and cashier |
| 4 | Access Control on Resource-Level | Ensure users can only access their own data (e.g., profile information, private documents)… | Covered | e2e/api/checkout.spec.ts: an order id cannot be guessed (404) |
| 5 | URL Access Restriction by Role | Check that non-privileged users cannot access URLs meant for admin functions (e.g., direct… | Covered | e2e/api/auth.spec.ts: 401 without a token, 403 for a cashier |
| 6 | Unauthorized API Calls | Ensure that users cannot access restricted APIs or perform privileged actions through the … | Covered | e2e/api/auth.spec.ts |
| 7 | Testing Horizontal Privilege Escalation | Test if regular users can access or modify other users' data by changing resource IDs in U… | Partly covered | e2e/api/checkout.spec.ts for orders; staff share the shop data by design |
| 8 | Testing Vertical Privilege Escalation | Check if users with lower privileges (e.g., regular users) can perform actions reserved fo… | Covered | e2e/api/auth.spec.ts: a cashier cannot promote themself; e2e/api/accounts.spec.ts: roles |
| 9 | Forced Browsing | Test if unauthorized users can access restricted pages or resources by guessing or directl… | Covered | e2e/api/auth.spec.ts, e2e/api/hardening.spec.ts: unknown routes give 404, admin routes 401 |
| 10 | Hidden Elements Manipulation | Check if users can enable hidden buttons or links (e.g., "Delete User" for regular users) … | Covered | the server checks the role on every call, whatever the page shows |
| 11 | Account Recovery via Security Questions | Test if account recovery flows (e.g., using security questions) are secure and that answer… | Not planned | no security questions |
| 12 | Access Control for Sensitive Data Fields | Verify that sensitive fields (e.g., credit card information, SSNs) are restricted to autho… | Covered | e2e/api/accounts.spec.ts: no password or hash in any answer from the staff list or /admin/me |
| 13 | Session-Based Authorization Testing | Ensure session tokens (e.g., JWT) reflect correct roles and that users’ session permission… | Covered | e2e/api/accounts.spec.ts: a role change takes effect on the next request |
| 14 | Privilege Persistence After Role Change | Test if a user retains unauthorized privileges after their role is downgraded (e.g., Admin… | Covered | e2e/api/accounts.spec.ts: demotion works at once |
| 15 | Authorization Enforcement on Client Side | Verify that client-side restrictions (e.g., disabled buttons or hidden elements) are also … | Covered | same as 10 |
| 16 | Testing Direct Object References (IDOR) | Ensure users cannot access other users' data by directly modifying object identifiers in U… | Covered | e2e/api/checkout.spec.ts |
| 17 | Insecure Direct Object Reference (IDOR) Prevention | Test if users can access or manipulate resources they should not have access to by modifyi… | Covered | e2e/api/checkout.spec.ts, e2e/api/auth.spec.ts |
| 18 | Unauthorized Access to System Settings | Test if regular users can access system-wide settings, configurations, or features that ar… | Covered | e2e/api/auth.spec.ts: settings can be read at the till but changed only by an owner (staff, products, orders, reports are 403) |
| 19 | Cross-Role Data Sharing Validation | Verify that data shared between users with different roles adheres to authorization rules … | Not planned | no data sharing between roles |
| 20 | Testing User Impersonation | Ensure that users cannot impersonate other users by modifying session tokens, cookies, or … | Covered | e2e/api/accounts.spec.ts: no token or a changed token never becomes another login |
| 21 | Access Control on Multi-Step Operations | Verify that multi-step operations (e.g., payment approval, deleting data) enforce authoriz… | Covered | e2e/api/checkout.spec.ts, e2e/api/discounts.spec.ts: the bag is checked again when the order is placed |
| 22 | Access Revocation for Deactivated Users | Verify that users who are deactivated or have their roles revoked cannot access the system… | Covered | e2e/api/accounts.spec.ts |
| 23 | Role Escalation Prevention in API Calls | Check that APIs enforce role-based access control properly and that unauthorized users can… | Covered | e2e/api/auth.spec.ts, e2e/api/accounts.spec.ts |
| 24 | Functionality Restrictions Based on Role | Test that users with specific roles have access to role-specific features only (e.g., cont… | Covered | e2e/api/auth.spec.ts: a cashier has the till only |
| 25 | File Access Control | Ensure users cannot download or view files that belong to other users or restricted areas … | Testable now | product pictures are public by design; confirm backups and server files are not served (not automated) |
| 26 | Unauthorized Action Logging | Verify that attempts to perform unauthorized actions (e.g., accessing admin panels, modify… | Gap | refused (401/403) calls are not written to the history |
| 27 | Access Control for Social Logins | Test if users logging in through social accounts (Google, Facebook) have correct role assi… | Not planned | no social login |
| 28 | Linking Social Accounts | Verify users can link their social accounts (e.g., link Google and Facebook to the same ac… | Not planned | no social login |
| 29 | Unlinking Social Accounts | Ensure users can unlink social accounts from their profile and revert to regular email-pas… | Not planned | no social login |
| 30 | Time-Based Role Restrictions | Test time-based restrictions, such as roles that expire after a certain period (e.g., temp… | Not planned | no time-limited roles |
| 31 | Access Control for External Services | Ensure proper access controls are in place when integrating with third-party services (e.g… | Not planned | no third-party access to the admin |
| 32 | User Role Downgrade and Privilege Retention Testing | Ensure that if a user's role is downgraded (e.g., from admin to user), they no longer reta… | Covered | e2e/api/accounts.spec.ts: demoted, then 403 on the next call |
| 33 | Redirection to Protected Pages after Login | Verify that users attempting to access protected pages while logged out are redirected to … | Testable now | browser: the admin redirects to its sign-in form (e2e/admin-login.spec.ts opens on it) |
| 34 | OAuth Token Scoping and Least Privilege | Ensure that OAuth tokens are scoped correctly, granting the minimum necessary permissions … | Not planned | no OAuth |
| 35 | Token Expiry and Revocation | Ensure that session tokens or JWTs expire after a certain period and cannot be reused. Tes… | Covered | e2e/api/accounts.spec.ts: 10 hour life, sign-out and switch-off end it |
| 36 | Authorization for User Deletion | Verify that only authorized users (e.g., admins) can delete accounts and that users cannot… | Covered | e2e/api/accounts.spec.ts: a login is switched off, never deleted; an owner cannot switch off their own |
| 37 | Read-Only Access for Certain Roles | Ensure that certain roles (e.g., auditors, reviewers) have read-only access and cannot mod… | Not planned | there is no read-only role: owner and cashier only |
| 38 | Testing Cross-Domain Authorization | If the application uses multiple domains (e.g., subdomains), ensure authorization is enfor… | Covered | e2e/api/hardening.spec.ts: CORS refuses another origin |
| 39 | Role Escalation Through Insecure Configuration | Test if misconfigured roles or permissions in the system’s configuration allow unauthorize… | Testable now | review nginx and .env settings before launch (not automated) |
| 40 | Suspicious Login Detection | Check if the system can detect and alert users of logins from unusual locations or devices… | Not planned | no location checks |
| 41 | Least Privilege Principle Enforcement | Ensure that each user role has only the minimum necessary permissions to perform their tas… | Covered | e2e/api/auth.spec.ts: the cashier is limited to the till |

### Payment

| # | Test case | What it asks | Status | Where or why |
|---|---|---|---|---|
| 1 | Payment Gateway Integration Testing | Ensure proper integration with third-party payment gateways (e.g., PayPal, Stripe). Test r… | Not planned | cash on delivery only: no card, gateway or wallet |
| 2 | Payment with Valid Card | Verify successful payment with valid card details (e.g., Visa, MasterCard, AMEX). | Not planned | cash on delivery only: no card, gateway or wallet |
| 3 | Payment with Invalid Card | Test payments fail with invalid card numbers, expired cards, or incorrect CVV. Example: In… | Not planned | cash on delivery only: no card, gateway or wallet |
| 4 | Payment with Insufficient Funds | Ensure payments fail when the user has insufficient funds in their account. Example: Testi… | Not planned | cash on delivery only: no card, gateway or wallet |
| 5 | Payment with Expired Card | Check that payments fail with an expired card. Example: Expiry date 12/23 for a transactio… | Not planned | cash on delivery only: no card, gateway or wallet |
| 6 | Payment with Different Currencies | Test payments in multiple currencies (e.g., USD, EUR, GBP) and ensure the correct conversi… | Not planned | cash on delivery only: no card, gateway or wallet |
| 7 | Handling Multiple Payment Methods | Verify support for various payment methods: credit cards, debit cards, bank transfers, e-w… | Not planned | cash on delivery only: no card, gateway or wallet |
| 8 | Save Card Details for Future Payments | Ensure users can securely save card details for future payments and test PCI-DSS complianc… | Not planned | cash on delivery only: no card, gateway or wallet |
| 9 | Delete Saved Card Details | Verify that users can delete saved card details and that no payment data is retained after… | Not planned | cash on delivery only: no card, gateway or wallet |
| 10 | Card Authentication (3D Secure/OTP) | Test the 3D Secure process (e.g., Visa Secure, Mastercard SecureCode) and OTP authenticati… | Not planned | cash on delivery only: no card, gateway or wallet |
| 11 | Transaction Success Notification | Ensure users receive notifications (e.g., email or SMS) for successful payments, with all … | Gap | no SMS or e-mail on a placed order until SMS is connected |
| 12 | Transaction Failure Notification | Test failure notifications are sent for declined or unsuccessful payments, with clear reas… | Not planned | no payment to fail |
| 13 | Payment Refund Process | Verify the refund process, ensuring users can request a refund and that it is processed ac… | Testable now | returns: /admin/orders/{id}/returned exists; not tested here |
| 14 | Partial Refund Testing | Ensure the system supports partial refunds (e.g., refunding only $50 of a $100 transaction… | Not planned | cash |
| 15 | Refund Notifications | Test that users receive proper notifications when refunds are processed, including details… | Gap | no notifications |
| 16 | Recurring Payments/Subscriptions | Verify that recurring payments for subscriptions work correctly (e.g., weekly, monthly) an… | Not planned | cash on delivery only: no card, gateway or wallet |
| 17 | Recurring Payment Cancellation | Ensure users can cancel recurring payments or subscriptions, and test that cancellations t… | Not planned | cash on delivery only: no card, gateway or wallet |
| 18 | Installment Payment Plans | Test installment payment options (e.g., pay in 3 or 6 monthly installments), ensuring prop… | Not planned | cash on delivery only: no card, gateway or wallet |
| 19 | Discounts and Promo Codes | Verify that discounts and promo codes are correctly applied to the total payment amount, e… | Covered | e2e/api/discounts.spec.ts: percent and fixed codes, use limits, switched-off and unknown codes |
| 20 | Multi-Currency Support | Check if the payment system handles multiple currencies correctly, including conversion ra… | Not planned | cash on delivery only: no card, gateway or wallet |
| 21 | Cross-Border Payments | Test payments from different countries, ensuring proper handling of local taxes, fees, and… | Not planned | cash on delivery only: no card, gateway or wallet |
| 22 | Payment with Fraudulent/Stolen Card | Verify that the payment system rejects transactions with flagged or stolen cards (e.g., us… | Not planned | cash on delivery only: no card, gateway or wallet |
| 23 | Duplicate Payment Prevention | Ensure the system detects and prevents accidental duplicate payments. Example: Clicking "P… | Covered | e2e/api/checkout.spec.ts: pressing "order" 4 times at once makes one order |
| 24 | Payment Processing Timeouts | Test how the system handles timeouts during payment processing, ensuring users are notifie… | Not planned | no gateway to time out |
| 25 | Retry Mechanism after Payment Failure | Verify that users are offered a retry option after a failed payment and that they don’t ne… | Not planned | cash on delivery only: no card, gateway or wallet |
| 26 | Session Expiry during Payment Process | Ensure the session times out after a defined period of inactivity during payment, requirin… | Not planned | cash on delivery only: no card, gateway or wallet |
| 27 | Payment Status Updates | Check that users can view real-time updates on the status of their payment (e.g., Pending,… | Partly covered | e2e/api/shopping.spec.ts: the order steps by number and phone; nothing is "payment" yet |
| 28 | Invoice Generation after Successful Payment | Verify that invoices or receipts are automatically generated and sent to the user after su… | Not checked | receipts and invoices in the admin were not checked |
| 29 | Tax Calculation | Ensure taxes are calculated correctly based on the user’s location, and displayed before t… | Partly covered | there is a tax read (/store/kc/tax), off until the owner sets a GST rate; no test sets one yet |
| 30 | Shipping Cost Calculation | Check that shipping costs are correctly calculated based on location and are included in t… | Covered | e2e/api/checkout.spec.ts, e2e/api/discounts.spec.ts: delivery is added once and never discounted |
| 31 | Discount and Tax Handling Together | Verify that discounts and taxes are applied correctly together, ensuring the order of appl… | Partly covered | e2e/api/discounts.spec.ts: a code is taken off the goods, delivery stays; no tax is applied yet |
| 32 | Secure Tokenization for Payments | Ensure card data is tokenized for secure storage and transmission during payment, preventi… | Not planned | cash on delivery only: no card, gateway or wallet |
| 33 | PCI-DSS Compliance Testing | Test the system for PCI-DSS compliance, ensuring secure handling of cardholder data (e.g.,… | Not planned | cash on delivery only: no card, gateway or wallet |
| 34 | Encryption of Payment Data | Verify that all payment data is encrypted during transmission (e.g., using SSL/TLS) and th… | Not planned | cash on delivery only: no card, gateway or wallet |
| 35 | Strong Customer Authentication (SCA) Compliance | Ensure the system complies with SCA regulations (e.g., in Europe) by requiring two-factor … | Not planned | cash on delivery only: no card, gateway or wallet |
| 36 | Failed Payment Handling | Ensure proper error messages are displayed for failed payments, indicating the reason for … | Covered | e2e/api/checkout.spec.ts: refused orders give a clear message and hold no stock |
| 37 | Chargeback Handling | Verify that chargebacks are correctly handled, ensuring disputed transactions are investig… | Not planned | no chargebacks with cash |
| 38 | Automatic Payment Reconciliation | Test automatic reconciliation of payments, ensuring that all successful transactions are p… | Not checked | cash reconciliation (the till drawer and dues) was not checked here |
| 39 | Manual Payment Reconciliation | Verify that manual reconciliation of payments can be performed for cases where automatic r… | Not checked | as 38 |
| 40 | Handling Payment Gateway Downtime | Test how the system behaves if the payment gateway is down, ensuring users are notified an… | Not planned | cash on delivery only: no card, gateway or wallet |
| 41 | API Response Time for Payments | Ensure that payment API response times meet performance benchmarks (e.g., under 2 seconds)… | Partly covered | tests/load (k6 smoke) checks p95; API time is not asserted per call |
| 42 | API Security for Payments | Verify that the payment API is secure, ensuring no vulnerabilities like SQL Injection, CSR… | Covered | e2e/api/hardening.spec.ts: injection and script text never give a 5xx or leak |
| 43 | Payment Retry after Gateway Timeout | Test if users can retry payments after a gateway timeout or failure without duplicating th… | Not planned | cash on delivery only: no card, gateway or wallet |
| 44 | Payment Flow Usability Testing | Check the entire user flow for making payments, ensuring it’s intuitive, with clear instru… | Needs storefront | the checkout page does not exist yet |
| 45 | Payment Method Availability Based on Country/Region | Test if the system only displays payment methods available in a particular country or regi… | Not planned | cash on delivery only: no card, gateway or wallet |
| 46 | Processing Fees Displayed Correctly | Verify that any processing fees (e.g., PayPal or credit card fees) are clearly displayed b… | Not planned | cash on delivery only: no card, gateway or wallet |
| 47 | Account Credit or Wallet Balance Payments | Ensure users can use account credit or wallet balances to make partial or full payments, c… | Not planned | cash on delivery only: no card, gateway or wallet |
| 48 | Wallet Recharge Functionality | Test wallet recharge functionality, ensuring users can top up their wallets using valid pa… | Not planned | cash on delivery only: no card, gateway or wallet |
| 49 | Multi-step Payment Process | Test multi-step payment processes (e.g., cart -> checkout -> payment -> confirmation) to e… | Needs storefront | the checkout screens do not exist yet; the API steps are in checkout |
| 50 | Payment Confirmation Page | Verify that the payment confirmation page shows the correct order details, including the t… | Needs storefront | no confirmation page yet; the API answer is in checkout |
| 51 | Session Expiry Handling on Payment Page | Ensure the session expires after a specific time during the payment process, and test if t… | Not planned | cash on delivery only: no card, gateway or wallet |
| 52 | Handling of Declined Transactions (Risk Management) | Test if the payment system handles declined transactions (e.g., due to fraud prevention me… | Not planned | cash on delivery only: no card, gateway or wallet |
| 53 | Integration with CRM/Order Management Systems | Verify that payments are properly integrated with CRM or order management systems, ensurin… | Covered | e2e/api/checkout.spec.ts: a placed order appears in the admin with the same totals |
| 54 | Payment Error Logging and Monitoring | Ensure that payment-related errors are logged and monitored, and that alerts are triggered… | Not checked | error logging and alerts: request ids and traces exist, but alert rules were not checked |
| 55 | Multi-Language Support for Payment Pages | Check if the payment pages are available in multiple languages, and ensure translations ar… | Not planned | cash on delivery only: no card, gateway or wallet |
| 56 | Cross-browser Compatibility | Verify that the payment process works correctly across different browsers (e.g., Chrome, F… | Needs storefront | needs the storefront |
| 57 | Cross-device Testing (Mobile/Tablet/Desktop) | Ensure that the payment system works smoothly on various devices, including desktops, tabl… | Needs storefront | needs the storefront |
| 58 | Mobile Payment Options (Apple Pay, Google Pay) | Test if mobile payment methods (Apple Pay, Google Pay) are supported and work seamlessly i… | Not planned | cash on delivery only: no card, gateway or wallet |
| 59 | Testing Payment with Multiple Orders | Test multiple simultaneous orders, ensuring that the system handles concurrent payments wi… | Covered | e2e/api/checkout.spec.ts: 4 presses make 1 order; 8 shoppers on 3 units make exactly 3 orders |
| 60 | Payment Retry after Failure (Graceful Handling) | Verify that the system offers users the option to retry after a failed payment, and that p… | Not planned | cash on delivery only: no card, gateway or wallet |
| 61 | Handling of Disputed Transactions | Ensure that disputed transactions (e.g., chargebacks) are handled properly by the system, … | Not planned | cash on delivery only: no card, gateway or wallet |
| 62 | Load Testing on Payment Gateway | Perform load testing on the payment system under heavy traffic conditions to ensure perfor… | Partly covered | tests/load k6 smoke only (2 visitors, 20 s) |
| 63 | Stress Testing for Payment System | Test the payment system under extreme load to see how it behaves during peak traffic or pa… | Testable now | a heavier k6 run is possible; not run |
| 64 | Localization Testing for Payment Amounts and Formats | Verify that the display of amounts, currency formats, and payment instructions is localize… | Needs storefront | needs the PNG conversion and the storefront |
| 65 | Invoice Generation for Failed Payments | Ensure that no invoice is generated for failed payments and that users are notified clearl… | Not planned | cash on delivery only: no card, gateway or wallet |
| 66 | Logging and Tracking of Transaction History | Test if the system logs all transaction histories properly, allowing users to view past pa… | Needs storefront | no customer accounts or order history page |
| 67 | Downloadable Receipts and Invoices | Ensure that users can download receipts and invoices for their payments in PDF or other fo… | Not checked | not checked |
| 68 | Transaction Summary on User Dashboard | Verify that users can view a summary of all completed, pending, and failed transactions on… | Needs storefront | no customer accounts |
| 69 | Gift Cards or Voucher Payments | Test the functionality of using gift cards or vouchers as a payment method, ensuring corre… | Not planned | cash on delivery only: no card, gateway or wallet |
| 70 | Max Transaction Amount Limits | Ensure the system enforces maximum transaction limits (e.g., $10,000 per transaction) and … | Partly covered | e2e/api/checkout.spec.ts: 1 to 100 of an item per line; there is no money cap per order |
| 71 | Testing Fraud Detection Mechanisms | Verify that built-in fraud detection mechanisms work (e.g., flagging suspicious transactio… | Not planned | cash on delivery only: no card, gateway or wallet |
| 72 | Two-factor Authentication (2FA) for Payment Security | Ensure two-factor authentication (e.g., SMS OTP, Google Authenticator) is required during … | Not planned | cash on delivery only: no card, gateway or wallet |
| 73 | Testing with Real Bank APIs in Production Mode | Once the system passes sandbox testing, verify that it works correctly with real bank APIs… | Not planned | cash on delivery only: no card, gateway or wallet |
| 74 | Security Testing for XSS/SQL Injection | Perform security testing to ensure the payment forms and APIs are protected from cross-sit… | Covered | e2e/api/hardening.spec.ts |
| 75 | Accessibility Testing for Payment Pages | Ensure that the payment pages are accessible to users with disabilities, supporting screen… | Needs storefront | needs the storefront |
| 76 | Timeout for Idle Sessions During Payment Process | Test idle timeout settings during payment, ensuring that users are logged out or redirecte… | Not planned | cash on delivery only: no card, gateway or wallet |
| 77 | Data Retention Policy for Failed Payments | Ensure that no sensitive data is retained for failed payments, and verify that the system … | Not planned | no payment data is kept |
| 78 | Testing Refund Process for Cryptocurrency Payments | Verify if cryptocurrency refunds (e.g., Bitcoin, Ethereum) are handled properly, accountin… | Not planned | cash on delivery only: no card, gateway or wallet |
| 79 | Testing of Bank Transfers (Direct Debit/ACH) | Test bank transfer payment methods, including direct debit and Automated Clearing House (A… | Not planned | cash on delivery only: no card, gateway or wallet |
| 80 | Handling of Payment Failures with Cryptocurrencies | Ensure that payment failures for cryptocurrency payments are handled properly and that the… | Not planned | cash on delivery only: no card, gateway or wallet |
| 81 | Testing Exchange Rates for Cryptocurrency Payments | Verify that the system applies the correct cryptocurrency exchange rates and ensures accur… | Not planned | cash on delivery only: no card, gateway or wallet |
| 82 | Backup and Disaster Recovery Plan Testing | Ensure the system has a robust disaster recovery plan in place, verifying backup procedure… | Testable now | pnpm backup / restore exist; a restore drill is not automated |
| 83 | Testing for User Roles and Permissions in Payment Management | Verify that different user roles (e.g., admin, user) have appropriate access to payment ma… | Covered | e2e/api/auth.spec.ts: orders, staff, discounts and reports are owner-only |
| 84 | Testing Notifications and Alerts for Admins | Ensure that admins receive real-time alerts and notifications for critical payment issues,… | Gap | no admin alerts |
| 85 | Testing for Cancellations or Aborted Payments Mid-Process | Test how the system handles user-initiated cancellations during the payment process, ensur… | Covered | e2e/api/checkout.spec.ts: cancelling an order frees its stock |
| 86 | Testing User Interface (UI) Responsiveness on Payment Pages | Check that the payment pages are responsive and adapt to different screen sizes, maintaini… | Needs storefront | needs the storefront |
| 87 | Payment Page A/B Testing | Verify that A/B testing can be conducted on payment pages to improve the user experience a… | Not planned | no A/B testing |
| 88 | Handling Multiple Currencies in a Single Transaction | Test if the system supports transactions involving multiple currencies, correctly converti… | Not planned | cash on delivery only: no card, gateway or wallet |
| 89 | Testing Auto-Retry for Failed Recurring Payments | Verify if the system automatically retries failed recurring payments (e.g., after a few da… | Not planned | cash on delivery only: no card, gateway or wallet |
| 90 | Audit Trail for Payment Activities | Ensure that an audit trail exists for all payment-related activities, tracking who perform… | Partly covered | e2e/api/discounts.spec.ts: staff actions are in the history; a customer placing an order is in the orders list but not in the history |

### eCommerce template (70 cases)

| # | ID | Case | Status | Where or why |
|---|---|---|---|---|
| 1 | TC001 | Home Page Load | Partly covered | e2e/smoke.spec.ts: the placeholder home page loads; no real home page yet |
| 2 | TC002 | Search Functionality | Partly covered | e2e/api/shopping.spec.ts: search over the API; no search box yet |
| 3 | TC003 | Product Category Navigation | Partly covered | e2e/api/catalogue.spec.ts, e2e/api/shopping.spec.ts: categories over the API; no pages yet |
| 4 | TC004 | View Product Details | Partly covered | e2e/api/catalogue.spec.ts: product data over the API; no product page yet |
| 5 | TC005 | Add Product to Cart | Covered | e2e/api/checkout.spec.ts, e2e/api/shopping.spec.ts |
| 6 | TC006 | View Cart | Covered | e2e/api/shopping.spec.ts: the bag is kept and read back |
| 7 | TC007 | Update Product Quantity | Covered | e2e/api/checkout.spec.ts: a changed quantity changes the total |
| 8 | TC008 | Remove Product from Cart | Covered | e2e/api/shopping.spec.ts: a line is removed by quantity 0 or by delete |
| 9 | TC009 | Checkout Process | Covered | e2e/api/checkout.spec.ts |
| 10 | TC010 | Login During Checkout | Planned (M7) | guest checkout at launch; signing in at checkout comes with customer accounts |
| 11 | TC011 | Successful User Registration | Planned (M7) | customer accounts with a phone code (PLAN.md M7, migration 0039); not built |
| 12 | TC012 | Failed User Registration | Planned (M7) | as 11 |
| 13 | TC013 | Successful User Login | Planned (M7) | as 11 |
| 14 | TC014 | Failed User Login | Planned (M7) | as 11 |
| 15 | TC015 | View Order History | Planned (M7) | order history comes with accounts (M7); a guest tracks an order by number and phone (shopping) |
| 16 | TC016 | Update Profile Information | Planned (M7) | profile and saved addresses come with accounts (M7) |
| 17 | TC017 | Apply Discount Code | Covered | e2e/api/discounts.spec.ts |
| 18 | TC018 | Invalid Discount Code | Covered | e2e/api/discounts.spec.ts |
| 19 | TC019 | Successful Payment Processing | Not planned | cash on delivery: an order is placed, nothing is paid online |
| 20 | TC020 | Failed Payment Processing | Not planned | no online payment |
| 21 | TC021 | Order Confirmation Email | Gap | no order e-mail or SMS until SMS is connected |
| 22 | TC022 | View Product Reviews | Partly covered | e2e/api/shopping.spec.ts: the reviews read |
| 23 | TC023 | Add Product Review | Covered | e2e/api/shopping.spec.ts: a review waits for the owner, one per phone and product, checked |
| 24 | TC024 | Filter Products by Price | Gap | the store API has no price filter |
| 25 | TC025 | Filter Products by Rating | Gap | the store API cannot filter products by rating (reviews can be filtered by stars) |
| 26 | TC026 | Sort Products | Gap | sorting is by date only (newest or oldest); no sort by price or name |
| 27 | TC027 | Logout Functionality | Covered | e2e/api/accounts.spec.ts |
| 28 | TC028 | Password Reset Request | Not planned | customers sign in with a phone code, not a password: no reset |
| 29 | TC029 | Successful Password Reset | Not planned | as 28 |
| 30 | TC030 | Failed Password Reset | Not planned | as 28 |
| 31 | TC031 | Check Out as Guest | Covered | e2e/api/checkout.spec.ts: every shop order is a guest order |
| 32 | TC032 | Guest Checkout with Invalid Data | Covered | e2e/api/checkout.spec.ts: bad phone and bad address are refused with nothing held |
| 33 | TC033 | Check Shipping Options | Covered | e2e/api/store-reads.spec.ts, e2e/api/checkout.spec.ts |
| 34 | TC034 | Verify Taxes and Fees | Partly covered | e2e/api/checkout.spec.ts: delivery is included; tax is off until the owner sets GST |
| 35 | TC035 | Check Responsive Design | Needs storefront | e2e has a phone project; there are no pages to check |
| 36 | TC036 | Verify Cookies Usage | Partly covered | e2e/api/accounts.spec.ts: the staff sign-in sets no cookie; cookies on the storefront were not checked (it is a placeholder) |
| 37 | TC037 | Verify Data Encryption | Not checked | HTTPS is done in front of nginx at deployment, not tested here |
| 38 | TC038 | Verify Terms and Conditions | Needs storefront | no page yet |
| 39 | TC039 | Verify Privacy Policy | Needs storefront | no page yet |
| 40 | TC040 | Check for 404 Error Handling | Covered | e2e/api/hardening.spec.ts: an unknown route gives a JSON 404 with no leak |
| 41 | TC041 | Verify Search Functionality with No Results | Covered | e2e/api/shopping.spec.ts: a miss is an empty list |
| 42 | TC042 | Validate Discount Code Usage | Covered | e2e/api/discounts.spec.ts: a use limit of 1 works once |
| 43 | TC043 | Check for Concurrent Sessions | Covered | e2e/api/accounts.spec.ts: staff sign-ins |
| 44 | TC044 | Verify User Profile Update | Planned (M7) | customer profile comes with accounts (M7) |
| 45 | TC045 | Test Out of Stock Notification | Covered | e2e/api/shopping.spec.ts: "tell me when it is back" |
| 46 | TC046 | Validate Payment Gateway Failure | Not planned | no payment gateway |
| 47 | TC047 | Check User Activity Log | Covered | e2e/api/discounts.spec.ts: the history records who did what |
| 48 | TC048 | Verify Return Process | Testable now | /admin/orders/{id}/returned exists; not tested here |
| 49 | TC049 | Check Product Image Loading | Not checked | image serving not checked |
| 50 | TC050 | Validate Cart Persistence | Covered | e2e/api/shopping.spec.ts: the bag is kept |
| 51 | TC051 | Verify Wishlist Functionality | Planned (M7) | wishlist is in the plan (M7, migration 0039); not in the store API yet |
| 52 | TC052 | Check for Error on Invalid Payment Method | Not planned | no payment method choice |
| 53 | TC053 | Validate Category Filtering | Covered | e2e/api/shopping.spec.ts, e2e/api/catalogue.spec.ts |
| 54 | TC054 | Verify User Logout Functionality | Covered | e2e/api/accounts.spec.ts, e2e/api/auth.spec.ts |
| 55 | TC055 | Test Product Review Submission | Covered | e2e/api/shopping.spec.ts: the same as 23 |
| 56 | TC056 | Check Order History Visibility | Needs storefront | no customer accounts or order history page |
| 57 | TC057 | Validate Shipping Options Availability | Covered | e2e/api/checkout.spec.ts, e2e/api/store-reads.spec.ts |
| 58 | TC058 | Verify Account Deletion | Not planned | decide with accounts: the plan does not say whether a customer can delete theirs |
| 59 | TC059 | Test for Session Timeout | Gap | a sign-in lasts a fixed 10 hours; no idle timeout |
| 60 | TC060 | Validate Search Functionality with Filters | Partly covered | e2e/api/shopping.spec.ts: search and category together are not combined in one test |
| 61 | TC061 | Validate User Registration with Existing Email | Planned (M7) | accounts are by phone number, which is unique (M7) |
| 62 | TC062 | Check Password Strength Validation | Not planned | no customer passwords: a phone code is used |
| 63 | TC063 | Verify CSRF Protection | Covered | e2e/api/accounts.spec.ts: a cookie alone signs nobody in |
| 64 | TC064 | Validate Accessibility Features | Needs storefront | no pages yet |
| 65 | TC065 | Check Cart Functionality Under Load | Partly covered | e2e/api/checkout.spec.ts: concurrent orders; tests/load k6 smoke |
| 66 | TC066 | Validate HTTPS Enforcement | Not checked | HTTPS is set up at deployment |
| 67 | TC067 | Verify Image Compression on Upload | Not checked | image upload and compression not checked |
| 68 | TC068 | Test Notification for Out of Stock Items | Covered | e2e/api/shopping.spec.ts: the same as 45 |
| 69 | TC069 | Validate Checkout Process for Multiple Items | Covered | e2e/api/shopping.spec.ts: two items in one order |
| 70 | TC070 | Verify Order Cancellation | Covered | e2e/api/checkout.spec.ts |
