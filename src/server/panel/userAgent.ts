import { PRODUCT_NAME, REPOSITORY } from "../../shared/brand.js";

/** What the panel calls itself when it asks other services for something. Modrinth and the makers of Paper want to know. */
export const USER_AGENT = `${PRODUCT_NAME} (+${REPOSITORY})`;
