-- Vérification du numéro du compte par SMS, exigée avant le financement du séquestre.
ALTER TYPE "OtpPurpose" ADD VALUE 'tel_verification';
