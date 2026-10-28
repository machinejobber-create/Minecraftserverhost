# External enforcement request playbook

Internal operating procedure for Tree Host staff. The public commitment is at [Customer Protection](/customer-protection). This playbook is operational guidance, not legal advice. Escalate uncertain, high-impact, cross-border, or time-sensitive demands to the Owner and qualified counsel.

## 1. What counts as an external request

Log any request from Mojang Studios, Microsoft, a rights holder, a hosting/network provider, a government body, law enforcement, or another third party that asks Tree Host to identify, inspect, change, restrict, suspend, disclose, or remove a customer's service or data.

Classify the request as one of:

- Informal request or voluntary policy request
- Minecraft EULA / Usage Guidelines allegation
- Copyright notice or counter-notice
- Trademark complaint
- Court order or subpoena
- Law-enforcement or government demand
- Immediate safety or security report
- Other

Do not label a request a court order, DMCA notice, or binding legal demand unless it actually is one.

## 2. Intake checklist

**Current intake limitation (important):** the authenticated external portal, organization-account workflow and private document-upload feature are not live yet. Do not tell senders to create an organization account or upload documents to a portal. Until the portal is deployed, acknowledge the request and route it to the Owner through the approved restricted channel. If documents are needed, the Owner must arrange an approved secure transfer method. Never request sensitive documents through Discord, social media, public links or an ordinary support attachment. Do not promise that ordinary email is a secure upload channel.


1. Preserve the original email/message, headers, delivery timestamp and attachments in the restricted staff inbox. Do not download or open suspicious executable files. Treat links and attachments as untrusted until checked.
2. Create or update the restricted record in **`/admin` → External requests** (requires the appropriate security permission). Do not use the public Customer Protection page as an internal case register.
3. Record the sender's organization, verified contact, reference number, request type, stated legal/contractual basis, exact requested action, affected customer/server identifiers, deadline, and evidence summary.
4. Do not paste passwords, payment-card data, full customer worlds, or unrelated personal data into the case record.
5. If the request names a customer, link the internal customer account ID and prepare a neutral customer-facing summary. Do not send notice until the notice check below is complete.

## 3. Authority and scope review

Before responding, answer each question in the case record:

- Who sent this, and have we verified the sender and channel?
- What legal instrument, contract term, policy, or other authority is actually cited?
- Does that authority apply to Tree Host, the customer, the service, the territory, and the requested data?
- Is the demand sufficiently specific to identify the content, account, server, data, and requested remedy?
- Is there a valid deadline, jurisdiction, signature, issuing body, and service method where relevant?
- Is the request broader than necessary? Can it be narrowed to one identifier, record, or action?
- Does the request conflict with privacy, consumer, data-protection, free-expression, or other applicable law?
- Is there a genuine and immediate safety or security risk?

A sender's assertion is not a legal conclusion. Do not tell a customer that they broke a law or violated Mojang policy merely because a third party alleged it.

## 4. Decision matrix

| Request | Staff response |
|---|---|
| Informal request with no stated authority | Ask for the exact basis, evidence, affected content and requested remedy. Do not treat it as automatically binding. |
| EULA / Usage Guidelines allegation | Identify the exact clause and explain why it applies to the hosted service. Consider context and the distinction between a server operator and an infrastructure provider. Escalate disputed interpretations. |
| Copyright notice | Route to the DMCA process and designated DMCA contact. Validate required elements; preserve the notice and follow the statutory counter-notice process. |
| Trademark complaint | Preserve and escalate to the Owner/counsel; do not treat it as a copyright notice. |
| Court order / subpoena | Verify authenticity, issuing authority, jurisdiction, scope, deadline and legal process. Obtain counsel review when possible. |
| Law-enforcement demand | Verify identity, legal authority, jurisdiction and scope. Escalate to the Owner/counsel. Emergency disclosure is only for a documented, qualifying emergency and applicable legal basis. |
| Immediate security or safety threat | Take proportionate steps needed to contain the risk; preserve evidence and notify the Owner. Reassess and narrow temporary measures promptly. |

## 5. Customer notice

Unless a law, order, gag provision, or documented safety risk prohibits notice, tell the affected customer:

- That a request was received and its general category.
- What service or information may be affected.
- Whether any action has been taken and why.
- What information Tree Host has disclosed, if any, and to whom, when notice is permitted.
- How to submit an appeal and what additional information would help.

Do not forward confidential third-party documents or privileged legal advice. Do not disclose information that would violate a legal restriction.

## 6. Response and challenge

When a request is unsupported, ambiguous, overbroad, or directed at the wrong entity:

1. Acknowledge receipt without admitting liability or agreeing to the request.
2. Ask the sender to identify the exact provision or legal authority, affected server/content, evidence, jurisdiction, scope, deadline and remedy.
3. Explain the distinction between Tree Host's infrastructure service and the customer's independent server operation where relevant.
4. Ask to narrow any request to the minimum necessary data or action.
5. Record all correspondence and the reason for accepting, narrowing, challenging, or rejecting the request.
6. Refer legal interpretation, threatened litigation, valid legal process, or high-impact restrictions to counsel.

Never obstruct a valid legal demand, destroy evidence, coach a customer to evade lawful process, or misrepresent what Tree Host has done.

## 7. Disclosure controls

No employee may disclose customer information to an outside organization merely because the organization asks. The Owner or a specifically authorized reviewer must approve disclosures, except where a documented emergency procedure and applicable law authorize immediate action.

For every disclosure, record:

- Case ID and date
- Recipient and verified contact
- Data categories disclosed
- Exact scope and method
- Stated legal basis and the reviewer's assessment
- Approving staff member
- Whether customer notice was provided or prohibited, and why

Disclose the minimum necessary. Do not grant standing access, credentials, scanning access, or unrestricted API access to an outside organization as a substitute for a specific request.

## 8. Restrictions and customer appeals

Use the least disruptive effective measure. Prefer a specific content change or temporary isolation over disabling an unrelated server or account. Preserve customer data where safe and lawful. Record the evidence, exact rule, scope, duration, and alternatives considered.

Customers can appeal at [Customer Protection](/customer-protection). A reviewer who was not solely responsible for the original decision should handle the appeal where staffing allows. Review the evidence and context, invite additional information, document the result, and notify the customer. An appeal does not stay an action required by law or an urgent safety measure.

## 9. Retention, legal holds and backups

- Request, appeal and disclosure records are normally retained up to 24 months after closure.
- A documented legal hold, pending dispute, safety obligation or law can extend retention. Do not delete held records.
- The register is stored under the configured Tree Host data directory with restrictive file permissions.
- Production backup archives include the configured data directory; the standard deployment backup script creates a nightly archive, keeps the configured number of local archives, and can copy them to a remote destination when configured. Confirm backup health and off-host configuration as part of launch readiness.
- Do not promise that a backup exists until the deployment's backup job and restore procedure have been tested. Access to backup archives must be limited to authorized operators.

## 10. Public transparency

The public report uses aggregate counts for the last 12 months. Never publish customer names, server IPs, account IDs, private request documents, personal data, privileged advice, or information whose disclosure is prohibited. Before publishing any narrative statement about a particular organization or incident, obtain Owner and legal review.

## 11. Response template

> We have received your request. Please identify the specific legal or contractual authority you rely on, the jurisdiction in which it applies, the exact customer/server/content identifier, the supporting evidence, the requested action and scope, and any applicable deadline. We will review the request independently and respond as appropriate. This acknowledgement is not an admission that the request is valid or that Tree Host agrees to the requested action.

## 12. Escalation

**Front-line staff rule:** Support staff may acknowledge receipt and ask for missing non-sensitive identifying details, but must not decide legal validity, accept or reject a demand, disclose customer information, suspend a customer, or promise a deadline. Route the matter to the Owner/Security reviewer. Only the Owner or expressly authorized reviewer may make the decision and approve disclosure.


Immediately escalate to the Owner and counsel for: court orders, subpoenas, law-enforcement demands, threatened litigation, claims involving multiple customers, requests for bulk customer data, requests for ongoing scanning or standing access, cross-border data demands, child safety issues, and any request that could disable a customer's service at scale.
