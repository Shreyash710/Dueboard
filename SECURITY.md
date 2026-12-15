# Reporting a security concern

Please use the latest build from the main branch. Older unpacked copies need manual updates.

If GitHub displays **Security → Report a vulnerability**, use that private form. Otherwise contact Shreyash710 privately through the channel where you received Dueboard and ask for a secure reporting channel before sharing details. Please do not post security reports in public issues.

Include the extension version, browser version, expected behavior and impact. Use fictional examples. Remove cookies, Moodle session details, private calendar links, passwords, student IDs, filenames and screenshots of student records. Never test against another student's account.

## Verifying a build

Download the Dueboard-extension artifact from a successful Security checks run in this repository. Extract the outer archive. In PowerShell, run `Get-FileHash .\Dueboard.zip -Algorithm SHA256` and compare the result with the digest in the same GitHub run summary. Stop if they differ. The digest covers the inner ZIP only. It is an integrity check, not a signature.
