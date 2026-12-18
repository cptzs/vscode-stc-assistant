/* STC Assistant | MIT | ASCII character tests for the STC251 multi-file linker. */
int isdigit(int ch) { return ch >= 48 && ch <= 57; }
int isupper(int ch) { return ch >= 65 && ch <= 90; }
int islower(int ch) { return ch >= 97 && ch <= 122; }
int isalpha(int ch) { return isupper(ch) || islower(ch); }
int isalnum(int ch) { return isalpha(ch) || isdigit(ch); }
int iscntrl(int ch) { return (ch >= 0 && ch < 32) || ch == 127; }
int isprint(int ch) { return ch >= 32 && ch <= 126; }
int isgraph(int ch) { return ch > 32 && ch <= 126; }
int ispunct(int ch) { return isgraph(ch) && !isalnum(ch); }
int isspace(int ch) { return ch == 32 || (ch >= 9 && ch <= 13); }
int isxdigit(int ch) { return isdigit(ch) || (ch >= 65 && ch <= 70) || (ch >= 97 && ch <= 102); }
int tolower(int ch) { if (isupper(ch)) return ch + 32; return ch; }
int toupper(int ch) { if (islower(ch)) return ch - 32; return ch; }
