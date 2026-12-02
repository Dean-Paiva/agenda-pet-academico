export type AppOwnerIdentity = {
  userId: string;
  email: string;
};

declare global {
  namespace Express {
    interface Request {
      owner?: AppOwnerIdentity;
    }
  }
}

export {};
