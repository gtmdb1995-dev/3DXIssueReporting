> **Archived.** The original brief for milestone M9 (PLAN.md §9). Only the login part was built (`src/api/transports/passport/`); the Zone Query part is out of scope. Kept for reference.

# 3DEXPERIENCE TypeScript Integration Instruction for Coding Agent

## Objective

Create a TypeScript service that authenticates against **3DEXPERIENCE 3DPassport**, establishes a session with **3DSpace**, and executes the **Zone Query REST API** (`/cvservlet/zonequeries`) similarly to the Java class `DMN_SpacesAssignment_mxJPO`.

The implementation must:

1. Authenticate using username/password.
2. Set the required Security Context.
3. Maintain authentication cookies/session.
4. Execute Zone Query requests.
5. Parse the JSON response.
6. Handle login/logout automatically.
7. Support Node.js 20+.

---

# Functional Background

The Java implementation performs:

```java
client.login(username, password);
client.setSecurityContext(security_context);

byte[] response = client.loadUrl(
    service_url,
    "POST",
    "application/json;charset=UTF-8",
    requestByte
);

client.logout();
```

where:

```java
service_url = 3DSpace_URL + "/cvservlet/zonequeries";
```

Authentication is performed against:

```text
3DPassport
```

while the REST service is hosted on:

```text
3DSpace
```

The authenticated session must be reused for all subsequent requests.

---

# Configuration

Implement environment variables:

```env
PASSPORT_URL=https://3dpassport.company.com
SPACE_URL=https://3dspace.company.com

USERNAME=batch.user
PASSWORD=secret

SECURITY_CONTEXT=VPLMProjectLeader.Company.CommonSpace
```

Configuration interface:

```ts
export interface IXConfig {
    passportUrl: string;
    spaceUrl: string;
    username: string;
    password: string;
    securityContext: string;
}
```

---

# Project Structure

```text
src/
│
├── config/
│   └── config.ts
│
├── clients/
│   └── ThreeDXClient.ts
│
├── services/
│   └── ZoneQueryService.ts
│
├── models/
│   ├── ZoneQueryRequest.ts
│   └── ZoneQueryResponse.ts
│
└── index.ts
```

---

# HTTP Stack

Use:

```bash
npm install axios axios-cookiejar-support tough-cookie
```

Required because 3DEXPERIENCE authentication relies heavily on cookies and redirects.

---

# ThreeDXClient

Implement:

```ts
export class ThreeDXClient {
    constructor(config: IXConfig)

    login(): Promise<void>

    logout(): Promise<void>

    post<T>(
        url: string,
        body: unknown
    ): Promise<T>
}
```

Responsibilities:

- maintain cookie jar
- handle redirects
- attach Security Context
- reuse authenticated session

---

# Login Implementation

Implement a dedicated login method.

Pseudo code:

```ts
async login() {

    // Obtain login page / CAS ticket if required

    await axios.get(passportUrl);

    // Submit credentials

    await axios.post(
        `${passportUrl}/login`,
        {
            username,
            password
        }
    );

    // Verify session exists

    // Save cookies automatically in CookieJar

}
```

The exact Passport flow may vary by release (R2021x, R2022x, R2023x, R2024x).

The code should support:

- redirects
- cookie-based authentication
- CAS ticket exchange

Do not hardcode URLs beyond configuration.

---

# Security Context

Every request to 3DSpace must include Security Context.

Provide helper:

```ts
private getHeaders() {
    return {
        "Content-Type": "application/json",
        "SecurityContext": this.config.securityContext
    };
}
```

If the platform expects:

```http
ENO_CSRF_TOKEN
```

or

```http
X-DS-SWYM-CSRFTOKEN
```

the framework must support adding them later.

---

# Zone Query Service

Implement:

```ts
export class ZoneQueryService {
    constructor(
        private client: ThreeDXClient
    ) {}

    async execute(
        request: ZoneQueryRequest
    ): Promise<ZoneQueryResponse>
}
```

---

# Request Model

Mirror the Java JSON structure.

Example:

```json
{
  "root_path_physicalid": [
    [
      "rootPid",
      "instancePid",
      "childPid"
    ]
  ],
  "label": "DMN_AutomaticSpacesAssignment",
  "select_bo": [
    "id",
    "name",
    "type",
    "physicalid",
    "label"
  ],
  "select_rel": [
    "id",
    "physicalid"
  ],
  "volume_filter": {
    "shape": {
      "distance": "0.005",
      "maybe3d": "true",
      "intersection_mode": "fully_in",
      "path_physicalid": [
        "spaceFolderPid",
        "spacePid",
        "shapePid"
      ]
    }
  }
}
```

Types:

```ts
export interface ZoneQueryRequest {
    root_path_physicalid: string[][];
    label: string;
    select_bo: string[];
    select_rel: string[];
    volume_filter: {
        shape: {
            distance: string;
            maybe3d: string;
            intersection_mode:
                | "fully_in"
                | "partly_in";
            path_physicalid: string[];
        };
    };
}
```

---

# Execute Zone Query

```ts
async execute(
    request: ZoneQueryRequest
): Promise<ZoneQueryResponse> {

    const endpoint =
        `${this.config.spaceUrl}/cvservlet/zonequeries`;

    return this.client.post(endpoint, request);
}
```

---

# Response Model

Support:

```json
{
  "results": [
    {
      "attributes": [...]
    },
    {
      "path": [...]
    }
  ]
}
```

Types:

```ts
export interface ZoneQueryAttribute {
    name: string;
    value: string;
}

export interface ZoneQueryResult {
    attributes?: ZoneQueryAttribute[];
    path?: string[];
}

export interface ZoneQueryResponse {
    results: ZoneQueryResult[];
}
```

---

# Authentication Error Handling

```ts
throw new Error(
    "3DPassport authentication failed"
);
```

```ts
throw new Error(
    "Security Context not authorized"
);
```

```ts
throw new Error(
    "3DSpace proxy timeout"
);
```

---

# Logging

Use:

```bash
npm install pino
```

Example:

```ts
logger.info("Login successful");

logger.info({
   url: endpoint
}, "Calling Zone Query");

logger.error(error);
```

Never log passwords.

---

# Usage Example

```ts
const client = new ThreeDXClient(config);

await client.login();

const zoneQuery =
    new ZoneQueryService(client);

const response =
    await zoneQuery.execute(request);

console.log(
    response.results.length
);

await client.logout();
```

---

# Additional Requirements

1. Use TypeScript strict mode.
2. No hardcoded URLs.
3. Cookie-based session management.
4. Support future CSRF token handling.
5. Retry on transient 502/503 errors.
6. Timeout after 60 seconds.
7. Unit-testable architecture.
8. Use async/await only.
9. Return strongly typed responses.
10. Follow the same login → query → logout lifecycle as the Java implementation.

---

# Important Note for the Agent

The provided Java code does not reveal the internals of `DMN_CAAi3dxClient_mxJPO.login()`.

Implement the authentication layer as a pluggable `AuthenticationProvider`, because actual 3DPassport flows vary by release and may require:

- CAS ticket acquisition
- Login Action endpoint
- LT/ST tickets
- JSESSIONID cookies
- CSRF token retrieval
- SAML federation (Azure AD / ADFS)

The Zone Query service implementation should remain independent from the authentication mechanism.
