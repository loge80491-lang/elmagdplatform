# R43 — Engineering, construction, and supply project requests

Adds migration `008_platform_projects.sql` and a generic project/request management workflow, limited to administration and coordination (no engineering design or calculations):
- Customer creates a request in engineering (HVAC, fire, elevators, structural, electrical, plumbing), construction, or materials supply.
- Customer lists own requests and sees their status.
- Admin reviews all requests and changes state through an audited endpoint.
- The portal notifications feed includes project updates scoped to the owner.

This is a project/request management foundation. It does not provide technical engineering advice, calculations, drawings, quotations, file attachments, or contractor payment workflows.
