import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
    interface User {
        phoneNumber: string;
        role: string;
    }
    interface Session {
        user: {
            name: string | null;
            phoneNumber: string;
            role: string;
            allowedPages: string[];
            disabled: boolean;
        };
    }
}

declare module "next-auth/jwt" {
    interface JWT {
        phoneNumber?: string;
        role?: string;
        allowedPages?: string[];
        disabled?: boolean;
    }
}
