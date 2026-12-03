class CitizenSendOtpRequest(BaseModel):
    contact: str = Field(
        ...,
        description="Mobile number in E.164 format or Email address",
    )


class CitizenSendOtpResponse(BaseModel):
    message: str
    contact: str
    expires_in_seconds: int


class CitizenVerifyOtpRequest(BaseModel):
    contact: str
    otp_code: str = Field(
        ...,
        min_length=6,
        max_length=6,
        pattern=r"^\d{6}$",
    )
    lat: Optional[float] = Field(
        None,
        ge=-90.0,
        le=90.0,
    )
    lng: Optional[float] = Field(
        None,
        ge=-180.0,
        le=180.0,
    )
    subscribed_alerts: Optional[bool] = Field(default=True)


class OfficialSendOtpRequest(BaseModel):
    official_id: str = Field(
        ...,
        description="Official badge ID, e.g. ADM-1001",
    )
    password: str = Field(
        ...,
        min_length=6,
    )


class OfficialSendOtpResponse(BaseModel):
    message: str
    official_id: str
    expires_in_seconds: int


class OfficialVerifyOtpRequest(BaseModel):
    official_id: str = Field(
        ...,
        description="Official badge ID, e.g. ADM-1001",
    )
    otp_code: str = Field(
        ...,
        min_length=6,
        max_length=6,
        pattern=r"^\d{6}$",
    )
