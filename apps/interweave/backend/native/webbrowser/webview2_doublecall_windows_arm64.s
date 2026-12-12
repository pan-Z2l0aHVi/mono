//go:build windows && arm64

#include "textflag.h"
#include "go_asm.h"

GLOBL ·callDoubleCOMABI0(SB), NOPTR|RODATA, $8
DATA ·callDoubleCOMABI0(SB)/8, $callDoubleCOM(SB)
TEXT callDoubleCOM(SB), NOSPLIT, $16
	MOVD	R19, 16(RSP)
	MOVD	R0, R19

	MOVD	doubleCOMCall_this(R19), R0
	FMOVD	doubleCOMCall_v(R19), F0
	MOVD	doubleCOMCall_fn(R19), R12
	BL	(R12)

	MOVD	R0, doubleCOMCall_hr(R19)
	MOVD	16(RSP), R19
	RET
