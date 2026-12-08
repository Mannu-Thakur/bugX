import React from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './queryClient';
import { ToastProvider } from '../shared/ui/toast/ToastProvider';
import { AuthProvider } from '../features/auth/AuthProvider';
import { InterviewProvider } from '../features/interview/InterviewContext';
import { XProvider } from '../features/x/XContext';

export const AppProviders: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <XProvider>
            <InterviewProvider>
              {children}
            </InterviewProvider>
          </XProvider>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
};

