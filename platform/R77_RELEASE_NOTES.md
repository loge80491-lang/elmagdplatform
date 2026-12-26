# R77 Release Notes

- Added explicit restore-target confirmation for the Compose database host, port, and database name.
- Rejects mismatched target identity before checksum/archive validation and before stopping the API.
- Added regression tests for required confirmations and execution ordering.
- No migrations were applied and no environment was deployed.
