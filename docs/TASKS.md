# Open work

- Obtain human confirmation of rotation for the previously exposed database password.
- Before rolling out the 72-byte login limit, provide an ownership-verified password reset or assisted recovery process and notify users. Older registration accepted up to 100 characters. bcrypt discarded bytes after byte 72, and the stored hash cannot identify affected accounts. This includes passwords with fewer than 72 characters when UTF-8 encoding exceeds the byte limit. Do not silently truncate login input or reset accounts in bulk.
- Review the registration 409 response alongside email verification. It currently reveals that an address is registered. Dummy bcrypt comparison reduces the login timing difference but does not guarantee identical end-to-end latency.
- Review proxy trust and shared rate-limit storage before multi-instance deployment. Current counters reset on restart, and distributed or account-targeted attempts can span multiple client IPs.
- Define session verification, revocation, logout and CSRF policy in CAF-004.
